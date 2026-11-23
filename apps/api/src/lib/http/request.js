export const getRequestToken = (req) => req.headers?.authorization || req.cookies?.auth_token || null;
