const ALLOWED = [
  /^\/\/\/\s*<reference\s/,
  /^(\/\/|\/\*)\s*@ts-expect-error\s+\S/,
  /^\/\/\s*oxlint-disable-next-line\s+[\w@/-]+(\s*,\s*[\w@/-]+)*\s+--\s+\S/,
  /^\/\/ Upstream: https:\/\/\S+ +\S/,
];

const OWN_RULE = /oxlint-(disable|enable).*artifax\//;

const message =
  "Delete this comment. Say it with a name, a type or a test, or fix the code it excuses. The only comments allowed are `// Upstream: <https URL> <what it forces>` for behavior we can't change, `@ts-expect-error <why>` and `oxlint-disable-next-line <rule> -- <why>`.";

const isAllowed = (text) => ALLOWED.some((form) => form.test(text)) && !OWN_RULE.test(text);

const noComments = {
  create(context) {
    const { sourceCode } = context;
    for (const { range, loc } of sourceCode.getAllComments()) {
      const text = sourceCode.text.slice(...range);
      if (!text.startsWith("#!") && !isAllowed(text)) context.report({ loc, message });
    }
    return {};
  },
};

export default { meta: { name: "artifax" }, rules: { "no-comments": noComments } };
