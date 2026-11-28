<script setup lang="ts">
// Settings → Claude: the remote MCP servers a chat with no folder may use (kit ADR 0014). A
// server's URL and header values go to the main module once and are never read back: the list it
// answers holds only the URL's origin and the headers' names (see src/remote-server-store.ts).
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  REMOTE_SERVER_CHANNELS,
  headersFromText,
  readOnlyToolsFromText,
  remoteServerSaveProblem,
  remoteServersFrom,
  type RemoteServer,
  type RemoteServerSave
} from '../../remote-servers'

const desktop = useDesktop()
const servers = ref<RemoteServer[]>()
const { run, busy, error } = useAsyncAction()

/** The form: a new server, or the saved one named `editing`. */
const editing = ref<string>()
const formOpen = ref(false)
const name = ref('')
/** A new URL; left empty, an edited server keeps its saved one. */
const url = ref('')
const readOnly = ref('')
/** New header lines; left empty, an edited server keeps its saved headers. */
const headers = ref('')

const editedServer = computed(() => servers.value?.find((server) => server.name === editing.value))

async function load(): Promise<void> {
  if (!desktop) return
  try {
    servers.value = remoteServersFrom(await desktop.invoke(REMOTE_SERVER_CHANNELS.list))
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

function openForm(server?: RemoteServer): void {
  editing.value = server?.name
  name.value = server?.name ?? ''
  url.value = ''
  readOnly.value = server?.readOnlyTools.join('\n') ?? ''
  headers.value = ''
  formOpen.value = true
}

function closeForm(): void {
  formOpen.value = false
  url.value = ''
  headers.value = ''
}

/** Saves the form; `clearHeaders` drops the saved headers of the edited server. */
const save = (clearHeaders = false) =>
  run(async () => {
    if (!desktop) return
    const typed = headersFromText(headers.value)
    // A new server, or new header lines, sends its headers; otherwise the saved ones stay.
    const sendHeaders = clearHeaders || editing.value === undefined || Object.keys(typed).length > 0
    const typedUrl = url.value.trim()
    const request: RemoteServerSave = {
      name: name.value.trim(),
      ...(typedUrl !== '' && { url: typedUrl }),
      readOnlyTools: readOnlyToolsFromText(readOnly.value),
      ...(sendHeaders && { headers: clearHeaders ? {} : typed })
    }
    const problem = remoteServerSaveProblem(request)
    if (problem !== undefined) throw new Error(problem)
    if (editing.value === undefined && request.url === undefined) throw new Error('Enter the server URL.')
    servers.value = remoteServersFrom(await desktop.invoke(REMOTE_SERVER_CHANNELS.save, request))
    closeForm()
  })

const remove = (server: RemoteServer) =>
  run(async () => {
    if (!desktop) return
    servers.value = remoteServersFrom(await desktop.invoke(REMOTE_SERVER_CHANNELS.remove, server.name))
    if (editing.value === server.name) closeForm()
  })

const hostOf = (address: string): string => {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

onMounted(load)
</script>

<template>
  <UCard>
    <template #header>
      <span class="font-medium">Remote MCP servers</span>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      Servers can only be added in the desktop app.
    </p>

    <div
      v-else
      class="flex flex-col gap-3"
    >
      <p
        class="text-sm text-muted"
        data-test="ai-chat-remote-disclosure"
      >
        A chat with no folder can use these servers' tools, such as Composio's. Claude asks you
        before each tool call, unless you list the tool as read-only. Whatever a tool sends and
        answers goes through the server's owner, not only this device.
      </p>

      <ul
        v-if="servers && servers.length > 0"
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="server in servers"
          :key="server.name"
          class="flex items-center justify-between gap-4 py-2"
          data-test="ai-chat-remote-server"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium">
              {{ server.name }}
              <span class="font-normal text-muted">· {{ hostOf(server.origin) }}</span>
            </p>
            <p class="text-xs text-muted">
              {{ server.readOnlyTools.length }} read-only
              {{ server.readOnlyTools.length === 1 ? 'tool' : 'tools' }}
              <template v-if="server.headerNames.length > 0">
                · headers: {{ server.headerNames.join(', ') }}
              </template>
            </p>
          </div>
          <div class="flex shrink-0 gap-2">
            <UButton
              label="Edit"
              color="neutral"
              variant="outline"
              size="sm"
              :disabled="busy"
              @click="openForm(server)"
            />
            <UButton
              label="Remove"
              color="neutral"
              variant="outline"
              size="sm"
              :disabled="busy"
              @click="remove(server)"
            />
          </div>
        </li>
      </ul>
      <p
        v-else-if="servers"
        class="text-sm text-muted"
      >
        No server added.
      </p>

      <form
        v-if="formOpen"
        class="flex flex-col gap-3"
        data-test="ai-chat-remote-form"
        @submit.prevent="save()"
      >
        <UFormField
          label="Name"
          help="Lower-case letters, digits and dashes, such as composio. It cannot change once saved."
        >
          <!-- The name keys the saved headers: an edited server keeps it. -->
          <UInput
            v-model="name"
            :spellcheck="false"
            :disabled="editing !== undefined"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="URL"
          :help="editedServer
            ? `Saved: ${editedServer.origin}/… Leave empty to keep it; a URL on another host drops the saved headers.`
            : 'The server\'s streamable HTTP endpoint. HTTPS, or plain HTTP on this computer.'"
        >
          <!-- The URL may hold a secret: it is never shown again once saved. -->
          <UInput
            v-model="url"
            type="password"
            autocomplete="off"
            :spellcheck="false"
            :placeholder="editedServer ? 'Paste a new URL to replace it' : 'https://'"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Read-only tools"
          help="Tool names that run without asking, separated by commas or lines. Leave empty to be asked every time."
        >
          <UTextarea
            v-model="readOnly"
            :rows="3"
            :spellcheck="false"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Headers"
          :help="editedServer && editedServer.headerNames.length > 0
            ? `Saved: ${editedServer.headerNames.join(', ')}. Leave empty to keep them.`
            : 'One “Name: value” per line, such as Authorization: Bearer …'"
        >
          <UTextarea
            v-model="headers"
            :rows="2"
            :spellcheck="false"
            autocomplete="off"
            class="w-full font-mono"
          />
        </UFormField>
        <p class="text-xs text-muted">
          The URL and the header values are stored encrypted on this device and are only sent to
          the server.
        </p>
        <div class="flex justify-end gap-2">
          <UButton
            v-if="editedServer && editedServer.headerNames.length > 0"
            label="Clear headers"
            color="neutral"
            variant="ghost"
            :disabled="busy"
            @click="save(true)"
          />
          <UButton
            label="Cancel"
            color="neutral"
            variant="outline"
            :disabled="busy"
            @click="closeForm"
          />
          <UButton
            type="submit"
            label="Save"
            :loading="busy"
            :disabled="name.trim() === '' || (editing === undefined && url.trim() === '')"
          />
        </div>
      </form>
      <div v-else>
        <UButton
          label="Add server"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          :disabled="busy || servers === undefined"
          data-test="ai-chat-remote-add"
          @click="openForm()"
        />
      </div>
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>
