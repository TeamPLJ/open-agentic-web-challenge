// Site action for agents: name, purpose, input schema, effect class and handler.
// The visitor must approve each call, and the result carries no descriptors or hashes.

export function createSiteActions({ confirm, run }) {
  return [{
    name: 'analyze_selected_photos',
    description: 'Compare the photos (1 to 3, front first) the visitor has selected on this page. '
      + 'Returns face similarity, image similarity and hash distance for each pair. Results are candidates for human review.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    effect: 'compute-private-data',
    async handler(args = {}) {
      if (Object.keys(args).length) throw new Error('This action takes no arguments.');
      if (!await confirm('An agent wants to analyze your selected photos. The photos stay on this device; '
        + 'the agent receives only the scores.')) {
        throw new Error('The visitor declined the analysis.');
      }
      return run();
    },
  }];
}

export function register(actions) {
  const byName = new Map(actions.map(a => [a.name, a]));
  globalThis.siteActions = {
    list: () => actions.map(({ handler, ...meta }) => meta),
    async call(name, args) {
      const action = byName.get(name);
      if (!action) throw new Error(`Unknown action: ${name}`);
      return action.handler(args);
    },
  };
}
