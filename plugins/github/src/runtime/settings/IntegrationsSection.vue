<script setup lang="ts">
// Registered with `ctx.addSettingsSection('integrations', …)` in module.ts: who the GitHub CLI is
// signed in as. The CLI keeps its own sign-in (`gh auth login`), so there is nothing to type here;
// "Check again" asks the CLI once more after signing in in a terminal.
import { GITHUB_CHANNELS, type GithubAccount } from '../../github'

const desktop = useDesktop()
const account = ref<GithubAccount>()
const { run, busy, error } = useAsyncAction()

const load = () =>
  run(async () => {
    if (!desktop) return
    account.value = (await desktop.invoke(GITHUB_CHANNELS.account)) as GithubAccount
  })

onMounted(load)
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium">GitHub</span>
        <UBadge
          v-if="account"
          :label="account.status === 'signed-in' ? 'Connected' : 'Not connected'"
          :color="account.status === 'signed-in' ? 'success' : 'neutral'"
          variant="subtle"
          data-test="github-status"
        />
      </div>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      GitHub can only be connected in the desktop app.
    </p>

    <div
      v-else
      class="flex items-center justify-between gap-4"
    >
      <div
        v-if="account?.status === 'signed-in'"
        class="text-sm"
        data-test="github-connected"
      >
        <p class="font-medium">
          @{{ account.login }}
        </p>
        <p class="text-muted">
          Signed in through the GitHub CLI (<code>gh</code>).
        </p>
      </div>
      <p
        v-else-if="account?.status === 'signed-out'"
        class="text-sm text-muted"
        data-test="github-signed-out"
      >
        Run <code>gh auth login</code> in a terminal, then check again.
      </p>
      <p
        v-else-if="account?.status === 'none'"
        class="text-sm text-muted"
        data-test="github-no-cli"
      >
        Install the GitHub CLI (<code>brew install gh</code>), run <code>gh auth login</code>, then check again.
      </p>
      <span v-else />

      <UButton
        v-if="account && account.status !== 'signed-in'"
        label="Check again"
        color="neutral"
        variant="outline"
        :loading="busy"
        @click="load"
      />
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>
