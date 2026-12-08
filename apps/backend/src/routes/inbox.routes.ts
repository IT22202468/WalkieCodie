import { randomUUID } from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  ApproveInboxReplyInputSchema,
  ConnectCalendarIcsInputSchema,
  DraftEmailInputSchema,
  InboxChannelSchema,
  IngestNotificationInputSchema,
  SyncInboxInputSchema,
  UpdateAutomationSettingsInputSchema,
  UpdateInboxDraftInputSchema,
  type ConnectorStatus,
  type InboxDigest,
} from '@walkie-codie/shared-types';
import type { CalendarService } from '../services/calendar.service.js';
import type { AssistantDataStore } from '../services/codie-store.js';
import type { InboxService } from '../services/inbox.service.js';
import {
  signGoogleOAuthState,
  verifyGoogleOAuthState,
} from '../services/jwt.service.js';
import type { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';

export interface InboxRoutesDeps {
  assistantStore: AssistantDataStore;
  inboxService: InboxService;
  calendarService: CalendarService;
  authenticate: preHandlerHookHandler;
  rateLimiter?: SlidingWindowRateLimiter;
  config: {
    googleClientId?: string;
    googleClientSecret?: string;
    googleCallbackUrl: string;
    jwtSecret: string;
  };
}

const DEFAULT_INBOX_MOBILE_REDIRECT = 'walkiecodie://inbox/callback';

function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === 'walkiecodie:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function appendQueryParams(baseUri: string, params: Record<string, string>): string {
  const url = new URL(baseUri);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export async function registerInboxRoutes(
  app: FastifyInstance,
  deps: InboxRoutesDeps
): Promise<void> {
  const { assistantStore, inboxService, calendarService, authenticate, config } = deps;

  async function buildConnectorStatus(userId: string): Promise<ConnectorStatus> {
    const [gmail, calendarIcsConnected] = await Promise.all([
      inboxService.getGmailConnectionInfo(userId),
      calendarService.isConnected(userId),
    ]);
    return {
      gmailOauthConfigured: Boolean(config.googleClientId && config.googleClientSecret),
      gmailConnected: gmail.connected,
      gmailEmail: gmail.email,
      calendarIcsConnected,
    };
  }

  app.get('/inbox/connectors/status', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    return buildConnectorStatus(userId);
  });

  app.get('/inbox/automation/settings', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    return inboxService.getAutomationSettings(userId);
  });

  app.put('/inbox/automation/settings', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = UpdateAutomationSettingsInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.badRequest(
        parsed.error.issues[0]?.message ?? 'Invalid automation settings'
      );
    }

    return inboxService.updateAutomationSettings(userId, parsed.data);
  });

  app.get<{
    Querystring: { redirect_uri?: string; mode?: string };
  }>('/inbox/google/connect', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    if (!config.googleClientId || !config.googleClientSecret) {
      return reply.serviceUnavailable(
        'Google OAuth is not configured on the backend. Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET to .env.'
      );
    }

    const redirectUri = request.query.redirect_uri ?? DEFAULT_INBOX_MOBILE_REDIRECT;
    if (!isAllowedRedirectUri(redirectUri)) {
      return reply.badRequest('Invalid redirect_uri');
    }

    const state = await signGoogleOAuthState(
      {
        userId,
        redirectUri,
        nonce: randomUUID(),
      },
      config.jwtSecret
    );

    const authorizeUrl = inboxService.getGmailClient().buildAuthorizeUrl({
      clientId: config.googleClientId,
      callbackUrl: config.googleCallbackUrl,
      state,
    });

    if (request.query.mode === 'redirect') {
      return reply.redirect(authorizeUrl);
    }

    return { authorizeUrl };
  });

  app.get<{
    Querystring: { code?: string; state?: string; error?: string };
  }>('/inbox/google/callback', async (request, reply) => {
    if (!config.googleClientId || !config.googleClientSecret) {
      return reply.serviceUnavailable('Google OAuth is not configured on the backend.');
    }

    const { code, state, error } = request.query;
    if (!state) {
      return reply.badRequest('Missing Google OAuth state');
    }

    let parsedState;
    try {
      parsedState = await verifyGoogleOAuthState(state, config.jwtSecret);
    } catch {
      return reply.badRequest('Invalid or expired Google OAuth state');
    }

    const redirectUri = isAllowedRedirectUri(parsedState.redirectUri)
      ? parsedState.redirectUri
      : DEFAULT_INBOX_MOBILE_REDIRECT;

    if (error) {
      return reply.redirect(appendQueryParams(redirectUri, { error }));
    }
    if (!code) {
      return reply.redirect(
        appendQueryParams(redirectUri, { error: 'Missing authorization code' })
      );
    }

    try {
      const tokens = await inboxService.getGmailClient().exchangeCode({
        code,
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        callbackUrl: config.googleCallbackUrl,
      });
      await inboxService.saveGmailTokens(parsedState.userId, tokens);
      return reply.redirect(
        appendQueryParams(redirectUri, {
          connected: 'gmail',
          email: tokens.email,
        })
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google token exchange failed';
      return reply.redirect(appendQueryParams(redirectUri, { error: msg }));
    }
  });

  app.delete('/inbox/google/disconnect', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    const removed = await inboxService.disconnectGmail(userId);
    return { disconnected: removed };
  });

  app.post('/calendar/ics/connect', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = ConnectCalendarIcsInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid iCal URL');
    }

    try {
      const result = await calendarService.connectIcs(userId, parsed.data.icsUrl);
      return result;
    } catch (err) {
      return reply.badRequest(
        err instanceof Error ? err.message : 'Failed to connect Google Calendar iCal feed'
      );
    }
  });

  app.delete('/calendar/ics/disconnect', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    const disconnected = await calendarService.disconnect(userId);
    return { disconnected };
  });

  app.post('/calendar/sync', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    try {
      return await calendarService.syncCalendar(userId);
    } catch (err) {
      return reply.badRequest(
        err instanceof Error ? err.message : 'Failed to sync calendar'
      );
    }
  });

  app.get('/calendar/events', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();
    const events = await calendarService.listUpcomingEvents(userId);
    return { events };
  });

  app.post('/inbox/sync', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    if (deps.rateLimiter) {
      const check = deps.rateLimiter.consume(userId);
      if (!check.allowed) {
        return reply
          .header('Retry-After', String(check.retryAfterSeconds))
          .code(429)
          .send({
            statusCode: 429,
            error: 'Too Many Requests',
            message: `Inbox sync rate limit reached. Try again in ${check.retryAfterSeconds}s.`,
          });
      }
    }

    const parsed = SyncInboxInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid sync request');
    }

    let emailSynced = 0;
    let calendarSynced = 0;
    const errors: string[] = [];

    if (parsed.data.includeEmail) {
      const gmail = await inboxService.getGmailConnectionInfo(userId);
      if (gmail.connected) {
        try {
          const emailResult = await inboxService.syncGmailInbox(userId, {
            maxEmails: parsed.data.maxEmails,
            provider: parsed.data.provider,
            model: parsed.data.model,
          });
          emailSynced = emailResult.syncedCount;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Gmail sync failed');
        }
      }
    }

    if (parsed.data.includeCalendar) {
      const calConnected = await calendarService.isConnected(userId);
      if (calConnected) {
        try {
          const calResult = await calendarService.syncCalendar(userId);
          calendarSynced = calResult.syncedCount;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Calendar sync failed');
        }
      }
    }

    if (errors.length > 0 && emailSynced === 0 && calendarSynced === 0) {
      return reply.badRequest(errors.join('; '));
    }

    return {
      emailSynced,
      calendarSynced,
      ...(errors.length > 0 ? { warnings: errors } : {}),
    };
  });

  app.get<{ Querystring: { channel?: string } }>(
    '/inbox/digest',
    { preHandler: authenticate },
    async (request, reply): Promise<InboxDigest> => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const parsedChannel = request.query.channel
        ? InboxChannelSchema.safeParse(request.query.channel)
        : null;
      const channelFilter = parsedChannel?.success ? parsedChannel.data : undefined;

      const [connectors, allItems, upcomingEvents] = await Promise.all([
        buildConnectorStatus(userId),
        assistantStore.listInboxItemsForUser(userId),
        calendarService.listUpcomingEvents(userId),
      ]);

      const items = channelFilter
        ? allItems.filter((i) => i.channel === channelFilter)
        : allItems;

      return {
        connectors,
        unreadCount: items.filter(
          (i) =>
            i.status === 'unread' ||
            i.status === 'drafted' ||
            i.status === 'needs_input'
        ).length,
        urgentCount: items.filter(
          (i) => i.priority === 'urgent' && i.status !== 'archived' && i.status !== 'sent'
        ).length,
        draftedCount: items.filter((i) => i.status === 'drafted' && Boolean(i.draftReply)).length,
        items,
        upcomingEvents,
      };
    }
  );

  app.post(
    '/inbox/ingest/notification',
    { preHandler: authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      if (deps.rateLimiter) {
        const check = deps.rateLimiter.consume(userId);
        if (!check.allowed) {
          return reply
            .header('Retry-After', String(check.retryAfterSeconds))
            .code(429)
            .send({
              statusCode: 429,
              error: 'Too Many Requests',
              message: `Notification ingest rate limit reached. Try again in ${check.retryAfterSeconds}s.`,
            });
        }
      }

      const parsed = IngestNotificationInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid notification payload'
        );
      }

      const outcome = await inboxService.ingestWhatsAppNotification(userId, parsed.data);
      if (outcome.ignored) {
        return reply.code(202).send(outcome);
      }
      return reply.code(201).send({
        ...outcome.item,
        decision: outcome.decision,
        confidence: outcome.confidence,
        questionForUser: outcome.questionForUser,
        allowedSender: outcome.allowedSender,
      });
    }
  );

  app.post('/inbox/draft', { preHandler: authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = DraftEmailInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid email draft');
    }

    const item = await inboxService.draftNewEmail(userId, parsed.data);
    return reply.code(201).send(item);
  });

  app.post<{ Params: { id: string } }>(
    '/inbox/:id/draft',
    { preHandler: authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const parsed = UpdateInboxDraftInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid draft update');
      }

      const updated = await inboxService.updateDraft(
        userId,
        request.params.id,
        parsed.data
      );
      if (!updated) {
        return reply.notFound('Inbox item not found');
      }
      return updated;
    }
  );

  app.post<{ Params: { id: string } }>(
    '/inbox/:id/mark-read',
    { preHandler: authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const updated = await assistantStore.updateInboxItem(
        request.params.id,
        userId,
        { status: 'read' }
      );
      if (!updated) {
        return reply.notFound('Inbox item not found');
      }
      return updated;
    }
  );

  app.post<{ Params: { id: string } }>(
    '/inbox/:id/approve-reply',
    { preHandler: authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const parsed = ApproveInboxReplyInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Explicit user confirmation is required'
        );
      }

      try {
        const sent = await inboxService.approveAndSend(
          userId,
          request.params.id,
          parsed.data
        );
        return sent;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to send email';
        if (msg.includes('not found')) {
          return reply.notFound(msg);
        }
        return reply.badRequest(msg);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    '/inbox/:id/mark-sent',
    { preHandler: authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const parsed = ApproveInboxReplyInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Explicit user confirmation is required'
        );
      }

      try {
        const updated = await inboxService.markWhatsAppSent(
          userId,
          request.params.id,
          parsed.data
        );
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update sent status';
        if (msg.includes('not found')) {
          return reply.notFound(msg);
        }
        return reply.badRequest(msg);
      }
    }
  );
}
