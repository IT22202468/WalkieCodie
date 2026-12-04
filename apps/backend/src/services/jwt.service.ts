import { SignJWT, jwtVerify } from 'jose';

export interface SessionPayload {
  userId: string;
  githubUsername: string;
}

export interface OAuthStatePayload {
  redirectUri: string;
  nonce: string;
}

function getSecretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  payload: SessionPayload,
  secret: string,
  expiresIn = '7d'
): Promise<string> {
  return new SignJWT({
    githubUsername: payload.githubUsername,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecretKey(secret));
}

export async function verifySessionToken(
  token: string,
  secret: string
): Promise<SessionPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(secret), {
    algorithms: ['HS256'],
  });

  if (typeof payload.sub !== 'string' || typeof payload.githubUsername !== 'string') {
    throw new Error('Invalid session token payload');
  }

  return {
    userId: payload.sub,
    githubUsername: payload.githubUsername,
  };
}

export async function signOAuthState(
  payload: OAuthStatePayload,
  secret: string
): Promise<string> {
  return new SignJWT({
    redirectUri: payload.redirectUri,
    nonce: payload.nonce,
    purpose: 'github_oauth_state',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(getSecretKey(secret));
}

export async function verifyOAuthState(
  stateToken: string,
  secret: string
): Promise<OAuthStatePayload> {
  const { payload } = await jwtVerify(stateToken, getSecretKey(secret), {
    algorithms: ['HS256'],
  });

  if (
    payload.purpose !== 'github_oauth_state' ||
    typeof payload.redirectUri !== 'string' ||
    typeof payload.nonce !== 'string'
  ) {
    throw new Error('Invalid OAuth state');
  }

  return {
    redirectUri: payload.redirectUri,
    nonce: payload.nonce,
  };
}

export interface GoogleOAuthStatePayload {
  userId: string;
  redirectUri: string;
  nonce: string;
}

export async function signGoogleOAuthState(
  payload: GoogleOAuthStatePayload,
  secret: string
): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    redirectUri: payload.redirectUri,
    nonce: payload.nonce,
    purpose: 'google_oauth_state',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(getSecretKey(secret));
}

export async function verifyGoogleOAuthState(
  stateToken: string,
  secret: string
): Promise<GoogleOAuthStatePayload> {
  const { payload } = await jwtVerify(stateToken, getSecretKey(secret), {
    algorithms: ['HS256'],
  });

  if (
    payload.purpose !== 'google_oauth_state' ||
    typeof payload.userId !== 'string' ||
    typeof payload.redirectUri !== 'string' ||
    typeof payload.nonce !== 'string'
  ) {
    throw new Error('Invalid Google OAuth state');
  }

  return {
    userId: payload.userId,
    redirectUri: payload.redirectUri,
    nonce: payload.nonce,
  };
}
