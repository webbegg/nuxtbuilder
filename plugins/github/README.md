# @nuxtbuilder/plugin-github

Your open GitHub pull requests, from the GitHub CLI, for an app page such as Indaface's Home.

- `<GithubPullRequests>`: a card listing them in two groups, by who has to act next:
  - **Your move**: pull requests whose review is requested from you (`review-requested:@me`), then
    your own pull requests with changes requested.
  - **Waiting on others**: your other open pull requests (`author:@me`, drafts left out), awaiting
    review, approved (ready to merge) or open in a repository that asks for no review.

  Each row shows the title, and below it the repository and number and why it is listed, then, in
  one cell at the right, its approvals (the reviewers whose latest review approves) and its comments
  (the conversation's comments plus the review threads on the code), each as an icon and a number
  when there is any, and the checks of its last commit; clicking one opens it in the browser. It
  reloads on mount, on window focus and every two minutes, and emits `attention` with the "Your move" count
  after each read. The `header` slot replaces its title (Indaface puts its Jira / GitHub tabs
  there); given a height, the card scrolls its list inside it. Each lane lists the latest update
  first.
- **Source**: one `gh api graphql` request with both searches (at most 50 each, most recently
  updated first). `gh` keeps its own sign-in (`gh auth login`), so the plugin stores nothing and
  never sees a token. `gh` is looked up in `PATH` and in the Homebrew and MacPorts folders
  (`/opt/homebrew/bin`, `/usr/local/bin`, `/opt/local/bin`), since an app started from the Finder
  does not get the shell's `PATH`.

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:github:pull-requests` | `{ source: 'gh', toReview, mine }`, or `{ source: 'none' }` when `gh` is not installed |
| `plugin:github:open` | opens a `https://github.com/<owner>/<repo>/pull/<number>` URL; refuses anything else |

## Tests

`pnpm --filter @nuxtbuilder/plugin-github test`: the parser and grouping, the `gh` lookup, and the
main module against a fake `gh` runner.
