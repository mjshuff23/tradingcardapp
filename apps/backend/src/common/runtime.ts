// Evaluate at call time so configuration loaded by Nest is available.
export const isLocalOnly = () => process.env.LOCAL_ONLY === "true";

// Hosting is opt-in and must agree with the sole allowed browser origin.
export function hostedDemoOrigin(): string | null {
  const origin = process.env.HOSTED_DEMO_ORIGIN;
  if (
    isLocalOnly() ||
    process.env.NODE_ENV !== "production" ||
    !origin ||
    origin !== process.env.CORS_ORIGIN ||
    !origin.startsWith("https://")
  )
    return null;
  try {
    return new URL(origin).origin === origin ? origin : null;
  } catch {
    return null;
  }
}
