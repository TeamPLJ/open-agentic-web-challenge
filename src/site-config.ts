// The standalone HTTP demos and unit tests use virtual public names. The build
// emits this module from the checked three-site settings for HTTPS runs.
export const sites = {
  DESK: { site: "DESK", origin: "https://desk.example", host: "desk.example", services: [] },
  SOCIAL: { site: "SOCIAL", origin: "https://social.example", host: "social.example", services: ["PROFILE", "PHOTO"] },
  VIDEO: { site: "VIDEO", origin: "https://video.example", host: "video.example", services: ["VIDEO"] },
} as const;
export const standalone = true;
