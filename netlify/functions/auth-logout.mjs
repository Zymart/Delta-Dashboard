import { makeCookie } from './lib/crypto.mjs';
import { isHttpsRequest, json } from './lib/http.mjs';

export default async (req) => {
  return json(
    { ok: true },
    200,
    {
      'set-cookie': makeCookie('delta_session', '', {
        maxAge: 0,
        secure: isHttpsRequest(req),
      }),
    }
  );
};
