// The standalone HTTP demos and unit tests use virtual public names. The build
// emits this module from the checked three-site settings for HTTPS runs.
export const sites = {
  DESK: { site: "DESK", origin: "https://desk.example", host: "desk.example", services: [] },
  SOCIAL: { site: "SOCIAL", origin: "https://social.example", host: "social.example", services: ["PROFILE", "PHOTO"] },
  VIDEO: { site: "VIDEO", origin: "https://video.example", host: "video.example", services: ["VIDEO"] },
} as const;
export const standalone = true;
// Production builds emit an empty allowlist. Only development builds may contact these services.
export const localModels: readonly string[] = [
  "http://127.0.0.1:11434/v1", "http://localhost:1234/v1",
  "http://localhost:11434/v1", "http://127.0.0.1:1234/v1",
];
