import express from 'express';
import crypto from 'crypto';
import Config from '../config/index.js';
import * as calendarReader from '../calendarReader.js';

export function createCalendarAuthRouter() {
  const router = express.Router();

  router.get('/status', async (_req, res) => {
    try {
      const userInfo = await calendarReader.getUserInfo();
      res.json({
        connected: Boolean(userInfo),
        email: userInfo?.email || null,
        name: userInfo?.name || null,
      });
    } catch (err) {
      res.status(500).json({ connected: false, error: err.message });
    }
  });

  router.get('/auth', async (req, res) => {
    try {
      const redirectUrl = new URL(Config.GOOGLE_REDIRECT_URI);
      // Ensure the session cookie is set on the exact host Google will call back
      // (fixes localhost:5173 vs 127.0.0.1:5000 cookie mismatch without changing Google Console).
      const reqHost = String(req.headers.host || '').split(':')[0];
      if (reqHost && reqHost !== redirectUrl.hostname) {
        return res.redirect(`${redirectUrl.origin}/calendar/auth`);
      }

      const client = calendarReader.createOAuthClient();
      const codes = await client.generateCodeVerifierAsync();
      const state = crypto.randomBytes(24).toString('hex');

      req.session.oauthState = state;
      req.session.codeVerifier = codes.codeVerifier;

      const authorizationUrl = client.generateAuthUrl({
        access_type: 'offline',
        scope: Config.GOOGLE_SCOPES,
        include_granted_scopes: true,
        prompt: 'consent',
        state,
        code_challenge: codes.codeChallenge,
        code_challenge_method: 'S256',
      });

      req.session.save((saveErr) => {
        if (saveErr) {
          return res.status(500).json({ error: saveErr.message });
        }
        return res.redirect(authorizationUrl);
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/callback', async (req, res) => {
    const { state, code } = req.query;
    const expectedState = req.session?.oauthState;

    if (!expectedState || state !== expectedState) {
      return res.redirect(`${Config.CLIENT_ORIGIN}/?flash_error=${encodeURIComponent('OAuth state mismatch. Please try again.')}`);
    }

    const codeVerifier = req.session?.codeVerifier;
    delete req.session.oauthState;
    delete req.session.codeVerifier;

    try {
      const client = calendarReader.createOAuthClient();
      const { tokens } = await client.getToken({
        code: String(code || ''),
        codeVerifier,
      });
      client.setCredentials(tokens);

      await calendarReader.saveCredentials(tokens);
      const userInfo = await calendarReader.getUserInfo();
      if (userInfo) {
        await calendarReader.saveCredentials(tokens, userInfo);
        req.session.userEmail = userInfo.email;
        req.session.userName = userInfo.name;
      }

      const connectedAs = userInfo?.email || 'your account';
      return res.redirect(
        `${Config.CLIENT_ORIGIN}/?flash_success=${encodeURIComponent(`Successfully connected Google Calendar for ${connectedAs}!`)}`
      );
    } catch (err) {
      return res.redirect(
        `${Config.CLIENT_ORIGIN}/?flash_error=${encodeURIComponent(`OAuth error: ${err.message}`)}`
      );
    }
  });

  router.get('/logout', async (req, res) => {
    await calendarReader.clearCredentials();
    if (req.session) {
      delete req.session.userEmail;
      delete req.session.userName;
    }
    res.json({ ok: true, message: 'Google Calendar disconnected.' });
  });

  return router;
}

export default createCalendarAuthRouter;

