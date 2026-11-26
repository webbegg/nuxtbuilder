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
  updated first). `gh` keeps its own sign-in (`gh auth login`), so the plugin never sees a token;
  it stores only the notification settings and the pull requests the check has seen. `gh` is looked up in `PATH` and in the Homebrew and MacPorts folders
  (`/opt/homebrew/bin`, `/usr/local/bin`, `/opt/local/bin`), since an app started from the Finder
  does not get the shell's `PATH`.
- **Unread notifications** (`plugin:github:unread`): GitHub's own unread state, from one
  `gh api notifications?per_page=50` (unread only, the API's default), newest first. Each item has
  the thread `id`, `reason` (`review_requested`, `mention`, `comment`, ...), subject `type`
  (`PullRequest`, `Issue`, ...), `repo`, `title`, the github.com `url` of the subject (the
  repository's page when the subject has none, such as a release) and `updatedAt`. When the
  notification is about a comment (its latest comment differs from its subject), `comment` holds
  `{ author, body, url }` with the body cut to 2000 characters, read with `gh api` for the first 20
  items only; a comment that cannot be read only loses its `comment`. It is read-only: nothing is
  marked read on GitHub, so snoozing or discarding an item is up to the caller. It takes no
  argument, and answers `{ source: 'gh', notifications }`, or `{ source: 'none' }` without `gh`.
- **Settings → Integrations → GitHub**: the account `gh` is signed in as (`gh api user`), or how
  to sign in (`gh auth login`) and a "Check again" button.
- **Settings → Notifications → GitHub**: a "New GitHub pull requests" switch (off by default) and
  the watched repositories (at most 20), added from the 100 most recently pushed repositories the
  account owns, collaborates on or reaches through its organizations, and removed with their trash
  button. Each has **New PRs** (opened by someone else, `-author:@me`) and **Review requests**
  (`review-requested:@me`). The main module checks every 2 minutes while the app runs, and on
  waking up, in one `gh api graphql` request with a search per checked box (at most 20 pull
  requests each); each new pull request shows an OS notification (`ctx.notify`, at most 5 per
  check, a review request once even when it is also new) that opens it when clicked. A search
  turned on, or of a repository just added, only records the pull requests already there on its
  first check, so it notifies nothing.

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:github:pull-requests` | `{ source: 'gh', toReview, mine }`, or `{ source: 'none' }` when `gh` is not installed |
| `plugin:github:unread` | `{ source: 'gh', notifications: [{ id, reason, type, repo, title, url, updatedAt, comment?: { author, body, url } }] }`, newest first, at most 50, or `{ source: 'none' }` when `gh` is not installed |
| `plugin:github:open` | opens a `https://github.com/<owner>/<repo>/pull/<number>` URL; refuses anything else |
| `plugin:github:account` | `{ status: 'signed-in', login }`, `{ status: 'signed-out', reason }`, or `{ status: 'none' }` without `gh` |
| `plugin:github:repositories` | `{ source: 'gh', repositories: [{ name, description }] }`, or `{ source: 'none' }` |
| `plugin:github:notification-settings` | `{ newPullRequests, repositories: [{ repo, newPullRequests, reviewRequests }], available }`; `available` while `gh` is signed in |
| `plugin:github:set-notification-settings` | saves `{ newPullRequests, repositories }`, answers as above |

## Actions for the assistant

The assistant panel's chat can run these (kit ADR 0009). They only read, so they run without an
approval card.

| Action | What it answers |
| --- | --- |
| `pull-requests` | The pull requests to review and the user's own, as the `pull-requests` channel answers |
| `notifications` | The unread notifications, as the `unread` channel answers |

## Tests

`pnpm --filter @nuxtbuilder/plugin-github test`: the parser and grouping, the unread notification
parser, the `gh` lookup, and the main module against a fake `gh` runner.
