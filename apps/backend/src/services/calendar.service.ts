import type { CalendarEvent } from '@walkie-codie/shared-types';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import type { AssistantDataStore, UpsertCalendarEventInput } from './codie-store.js';

export type IcsFetcher = (url: string) => Promise<string>;

export interface CalendarServiceOptions {
  assistantStore: AssistantDataStore;
  credentialEncryptionKey: string;
  fetchIcs?: IcsFetcher;
}

interface StoredCalendarSecret {
  icsUrl: string;
}

const defaultFetchIcs: IcsFetcher = async (url: string) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'text/calendar, text/plain' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Calendar feed returned HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
};

export function normalizeCalendarIcsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const normalized = trimmed.startsWith('webcal://')
    ? `https://${trimmed.slice('webcal://'.length)}`
    : trimmed;
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Calendar URL must start with https:// or webcal://');
  }
  return parsed.toString();
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(rawValue: string): { date: Date; allDay: boolean } | null {
  const value = rawValue.trim();
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0));
    return Number.isNaN(date.getTime()) ? null : { date, allDay: true };
  }

  const dateTimeMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i.exec(value);
  if (!dateTimeMatch) return null;

  const [, y, m, d, hh, mm, ss, z] = dateTimeMatch;
  const date = z
    ? new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)))
    : new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));

  return Number.isNaN(date.getTime()) ? null : { date, allDay: false };
}

/**
 * Parses an RFC 5545 iCalendar string into normalized upcoming event objects.
 */
export function parseIcsFeed(icsText: string, userId: string): UpsertCalendarEventInput[] {
  const unfolded = icsText.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');

  const events: UpsertCalendarEventInput[] = [];
  let current: {
    uid?: string;
    summary?: string;
    description?: string;
    location?: string;
    startsAt?: Date;
    endsAt?: Date | null;
    allDay?: boolean;
  } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.startsAt && current.summary) {
        events.push({
          userId,
          externalId:
            current.uid ||
            `ics-${current.startsAt.toISOString()}-${current.summary.slice(0, 32)}`,
          title: current.summary,
          description: current.description ?? null,
          location: current.location ?? null,
          startsAt: current.startsAt,
          endsAt: current.endsAt ?? null,
          allDay: current.allDay ?? false,
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawKey = line.slice(0, colonIdx);
    const key = rawKey.split(';')[0]?.toUpperCase();
    const val = line.slice(colonIdx + 1);

    switch (key) {
      case 'UID':
        current.uid = val.trim();
        break;
      case 'SUMMARY':
        current.summary = unescapeIcsText(val);
        break;
      case 'DESCRIPTION':
        current.description = unescapeIcsText(val);
        break;
      case 'LOCATION':
        current.location = unescapeIcsText(val);
        break;
      case 'DTSTART': {
        const parsed = parseIcsDate(val);
        if (parsed) {
          current.startsAt = parsed.date;
          current.allDay = parsed.allDay;
        }
        break;
      }
      case 'DTEND': {
        const parsed = parseIcsDate(val);
        if (parsed) {
          current.endsAt = parsed.date;
        }
        break;
      }
    }
  }

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export class CalendarService {
  private readonly assistantStore: AssistantDataStore;
  private readonly encryptionKey: string;
  private readonly fetchIcs: IcsFetcher;

  constructor(options: CalendarServiceOptions) {
    this.assistantStore = options.assistantStore;
    this.encryptionKey = options.credentialEncryptionKey;
    this.fetchIcs = options.fetchIcs ?? defaultFetchIcs;
  }

  async isConnected(userId: string): Promise<boolean> {
    const encrypted = await this.assistantStore.getEncryptedConnectorSecret(
      userId,
      'google_calendar_ics'
    );
    return Boolean(encrypted);
  }

  async connectIcs(
    userId: string,
    rawUrl: string
  ): Promise<{ syncedCount: number; events: CalendarEvent[] }> {
    const normalizedUrl = normalizeCalendarIcsUrl(rawUrl);
    const icsText = await this.fetchIcs(normalizedUrl);
    if (!icsText.includes('BEGIN:VCALENDAR')) {
      throw new Error(
        'The URL did not return valid iCalendar (.ics) data. Double-check your Secret address in iCal format.'
      );
    }

    const encrypted = encryptSecret(
      JSON.stringify({ icsUrl: normalizedUrl } satisfies StoredCalendarSecret),
      this.encryptionKey
    );
    await this.assistantStore.upsertConnectorSecret(
      userId,
      'google_calendar_ics',
      encrypted
    );

    const parsed = parseIcsFeed(icsText, userId);
    const now = Date.now();
    const minWindow = now - 24 * 60 * 60 * 1000;
    const maxWindow = now + 90 * 24 * 60 * 60 * 1000;
    const relevant = parsed.filter(
      (ev) => ev.startsAt.getTime() >= minWindow && ev.startsAt.getTime() <= maxWindow
    );

    await this.assistantStore.deleteCalendarEventsForUser(userId);
    const saved =
      relevant.length > 0
        ? await this.assistantStore.upsertCalendarEvents(userId, relevant)
        : [];
    return { syncedCount: saved.length, events: saved };
  }

  async syncCalendar(
    userId: string
  ): Promise<{ syncedCount: number; events: CalendarEvent[] }> {
    const encrypted = await this.assistantStore.getEncryptedConnectorSecret(
      userId,
      'google_calendar_ics'
    );
    if (!encrypted) {
      throw new Error('Google Calendar .ics URL is not connected');
    }

    const parsedSecret = JSON.parse(
      decryptSecret(encrypted, this.encryptionKey)
    ) as StoredCalendarSecret;
    const icsText = await this.fetchIcs(parsedSecret.icsUrl);
    const parsed = parseIcsFeed(icsText, userId);

    const now = Date.now();
    const minWindow = now - 24 * 60 * 60 * 1000;
    const maxWindow = now + 90 * 24 * 60 * 60 * 1000;
    const relevant = parsed.filter(
      (ev) => ev.startsAt.getTime() >= minWindow && ev.startsAt.getTime() <= maxWindow
    );

    await this.assistantStore.deleteCalendarEventsForUser(userId);
    const saved =
      relevant.length > 0
        ? await this.assistantStore.upsertCalendarEvents(userId, relevant)
        : [];
    return { syncedCount: saved.length, events: saved };
  }

  async disconnect(userId: string): Promise<boolean> {
    await this.assistantStore.deleteCalendarEventsForUser(userId);
    return this.assistantStore.deleteConnectorSecret(userId, 'google_calendar_ics');
  }

  async listUpcomingEvents(userId: string, limit = 20): Promise<CalendarEvent[]> {
    const fromDate = new Date(Date.now() - 60 * 60 * 1000);
    const all = await this.assistantStore.listCalendarEventsForUser(userId, fromDate);
    return all.slice(0, limit);
  }
}
