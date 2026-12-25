import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const config = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'));
if (!process.env.GITHUB_TOKEN) {
  console.log('GITHUB_TOKEN is missing. Skipping GitHub data fetch; the renderer will use existing or sample data.');
  process.exit(0);
}

const end = new Date();
const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - 364));
const query = `
  query Profile($login: String!, $from: DateTime!, $to: DateTime!, $cursor: String) {
    user(login: $login) {
      followers { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions totalPullRequestContributions totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
      repositories(first: 100, after: $cursor, ownerAffiliations: [OWNER], privacy: PUBLIC) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          name isFork stargazerCount
          languages(first: 100, orderBy: {field: SIZE, direction: DESC}) {
            edges { size node { name color } }
          }
        }
      }
    }
  }`;

let cursor = null;
let first;
const repos = [];
do {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'content-type': 'application/json',
      'user-agent': 'profile-cards'
    },
    body: JSON.stringify({
      query,
      variables: { login: config.username, from: start.toISOString(), to: end.toISOString(), cursor }
    })
  });
  if (!response.ok) throw new Error(`GitHub GraphQL returned HTTP ${response.status}`);
  const result = await response.json();
  if (result.errors?.length) throw new Error(result.errors.map(error => error.message).join('; '));
  const user = result.data?.user;
  if (!user) throw new Error(`GitHub user not found: ${config.username}`);
  first ??= user;
  repos.push(...user.repositories.nodes.filter(Boolean));
  cursor = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
} while (cursor);

const collection = first.contributionsCollection;
const languages = new Map();
for (const repo of repos.filter(repo => !repo.isFork)) {
  for (const { size, node } of repo.languages.edges) {
    const item = languages.get(node.name) ?? { name: node.name, color: node.color, bytes: 0 };
    item.bytes += size;
    languages.set(node.name, item);
  }
}
const data = {
  source: 'github',
  username: config.username,
  from: start.toISOString().slice(0, 10),
  to: end.toISOString().slice(0, 10),
  stats: {
    commits: collection.totalCommitContributions,
    prs: collection.totalPullRequestContributions,
    issues: collection.totalIssueContributions,
    stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
    repos: first.repositories.totalCount,
    followers: first.followers.totalCount
  },
  totalContributions: collection.contributionCalendar.totalContributions,
  days: collection.contributionCalendar.weeks.flatMap(week => week.contributionDays)
    .filter(day => day.date >= start.toISOString().slice(0, 10) && day.date <= end.toISOString().slice(0, 10)),
  languages: [...languages.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
};
await mkdir(new URL('./data/', import.meta.url), { recursive: true });
await writeFile(new URL('./data/github.json', import.meta.url), JSON.stringify(data, null, 2) + '\n');
console.log(`Saved public GitHub data to ${fileURLToPath(new URL('./data/github.json', import.meta.url))}`);
