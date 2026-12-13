/** Example projects for the studio: a repository, a brief, and the plan a reviewer would sign off on. */
export interface PlannedTask {
  title: string;
  kind: "Feature" | "Bug" | "Docs" | "Example" | "Test";
  goal: string;
  doneWhen: string;
  scope: string[];
  size: "S" | "M";
  /** USDC */
  reward: string;
}
export interface Milestone {
  name: string;
  tasks: PlannedTask[];
}
export interface Example {
  id: string;
  name: string;
  repo: string;
  brief: string;
  milestones: Milestone[];
}

export const EXAMPLES: Example[] = [
  {
    id: "tipjar",
    name: "Tip jar for maintainers",
    repo: "https://github.com/you/tipjar",
    brief:
      "A one-page tip jar an open-source maintainer can drop into a README. A visitor picks an amount, pays in USDC, and sees a thank-you with the transaction. " +
      "It needs a small API that returns a 402 with the price, a page with three preset amounts, a list of the latest tips, and docs good enough that someone can deploy it in ten minutes.",
    milestones: [
      {
        name: "Milestone 1: a tip can be paid",
        tasks: [
          { title: "POST /tip answers 402 with the price in USDC", kind: "Feature", goal: "Add the endpoint that quotes a tip as an x402 payment requirement.", doneWhen: "`npm test -- tip-quote` passes.", scope: ["src/api/", "test/"], size: "M", reward: "0.08" },
          { title: "Accept a signed payment and record the tip", kind: "Feature", goal: "Verify the PAYMENT-SIGNATURE header, settle it, and store the tip with its transaction.", doneWhen: "`npm test -- tip-settle` passes.", scope: ["src/api/", "test/"], size: "M", reward: "0.10" },
          { title: "Reject a payment below the quoted amount", kind: "Bug", goal: "An underpaid tip must get a fresh 402, not a thank-you.", doneWhen: "`npm test -- underpay` passes.", scope: ["src/api/", "test/"], size: "S", reward: "0.04" },
        ],
      },
      {
        name: "Milestone 2: someone can use it",
        tasks: [
          { title: "Tip page with three preset amounts", kind: "Feature", goal: "A single page with 1, 5 and 20 USDC buttons that calls POST /tip.", doneWhen: "`npm test -- page` passes.", scope: ["src/page/", "test/"], size: "M", reward: "0.08" },
          { title: "Show the five latest tips", kind: "Feature", goal: "List amount, time and a link to the transaction for the latest five tips.", doneWhen: "`npm test -- latest` passes.", scope: ["src/page/", "src/api/", "test/"], size: "S", reward: "0.05" },
          { title: "Ten-minute deploy guide", kind: "Docs", goal: "A README section that takes a new user from clone to a live tip jar.", doneWhen: "`npm run docs:check` passes: every command in the guide runs.", scope: ["README.md", "docs/"], size: "S", reward: "0.03" },
        ],
      },
    ],
  },
  {
    id: "linkcheck",
    name: "Broken-link checker for docs",
    repo: "https://github.com/you/linkcheck",
    brief:
      "A command-line tool that finds broken links in a folder of Markdown files. It should check relative links and heading anchors without the network, check external links with a flag, " +
      "print results a person can scan, and exit non-zero so it can run in CI. Ship it with a GitHub Action example.",
    milestones: [
      {
        name: "Milestone 1: find broken links offline",
        tasks: [
          { title: "Collect every link from a folder of Markdown", kind: "Feature", goal: "Walk a directory and return each link with its file and line.", doneWhen: "`npm test -- collect` passes.", scope: ["src/", "test/"], size: "S", reward: "0.05" },
          { title: "Report relative links that point nowhere", kind: "Feature", goal: "A relative link whose target file is missing is reported with file and line.", doneWhen: "`npm test -- relative` passes.", scope: ["src/", "test/"], size: "S", reward: "0.05" },
          { title: "Check #heading anchors", kind: "Feature", goal: "A link to a heading that does not exist in the target file is reported.", doneWhen: "`npm test -- anchors` passes.", scope: ["src/", "test/"], size: "M", reward: "0.08" },
        ],
      },
      {
        name: "Milestone 2: usable in CI",
        tasks: [
          { title: "Exit code 1 when anything is broken", kind: "Bug", goal: "The CLI currently exits 0 even when it reports broken links.", doneWhen: "`npm test -- exit-code` passes.", scope: ["src/cli.ts", "test/"], size: "S", reward: "0.03" },
          { title: "--external flag for http links", kind: "Feature", goal: "With the flag, request each external link once and report non-2xx answers.", doneWhen: "`npm test -- external` passes.", scope: ["src/", "test/"], size: "M", reward: "0.08" },
          { title: "GitHub Action example", kind: "Example", goal: "A workflow file that runs the checker on pull requests.", doneWhen: "`npm run examples:check` passes.", scope: ["examples/", "README.md"], size: "S", reward: "0.03" },
        ],
      },
    ],
  },
];
