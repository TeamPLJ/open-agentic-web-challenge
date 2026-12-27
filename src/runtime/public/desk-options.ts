/** The only tool available in public chat. No arguments, case state or partner requests. */
export const deskOptions = {
  name: "get_desk_options",
  description: "Read the sites and kinds of posts this desk supports, and how to start or check a demo request.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
} as const;

export const optionsDefinition = {
  name: deskOptions.name, toolbox: deskOptions.name,
  function: { description: deskOptions.description, parameters: deskOptions.parameters },
} as const;
