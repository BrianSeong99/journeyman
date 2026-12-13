/**
 * Creates or updates the task labels in a repository from .github/labels.yml.
 *
 *   GITHUB_TOKEN=... npm run labels -- owner/repo
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { Octokit } from "@octokit/rest";
import { parse } from "yaml";

const target = process.argv[2];
if (!target?.includes("/") || !process.env.GITHUB_TOKEN) {
  console.error("usage: GITHUB_TOKEN=... npm run labels -- owner/repo");
  process.exit(1);
}
const [owner, repo] = target.split("/") as [string, string];
const labels = parse(readFileSync(new URL("../../.github/labels.yml", import.meta.url), "utf8")) as { name: string; color: string; description?: string }[];
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

for (const label of labels) {
  try {
    await octokit.issues.updateLabel({ owner, repo, name: label.name, color: label.color, description: label.description });
    console.log(`updated  ${label.name}`);
  } catch (err) {
    if ((err as { status?: number }).status !== 404) throw err;
    await octokit.issues.createLabel({ owner, repo, ...label });
    console.log(`created  ${label.name}`);
  }
}
