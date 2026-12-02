/**
 * Email-code lifetime. Supabase Auth's Email OTP expiration must be set to the
 * same value (05-ops § Human setup), or the cookie and the code drift apart.
 */
export const OTP_EXPIRY_SECONDS = 600;
