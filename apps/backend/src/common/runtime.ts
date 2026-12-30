// Evaluate at call time so configuration loaded by Nest is available.
export const isLocalOnly = () => process.env.LOCAL_ONLY === "true";
