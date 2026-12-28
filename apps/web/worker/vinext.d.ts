// vinext generates this module at build time and ships no types for it.
declare module 'virtual:vinext-worker-entry' {
  const handler: {
    fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response>;
  };
  export default handler;
}
