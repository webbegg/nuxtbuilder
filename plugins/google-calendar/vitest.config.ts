import pluginTestConfig from '@nuxtbuilder/kit/vitest'
import { mergeConfig } from 'vitest/config'

// A fixed time zone ahead of UTC (UTC+1 in November), so tests of "today" (the local day)
// do not depend on the machine's time zone and would catch a day computed in UTC.
export default mergeConfig(pluginTestConfig, { test: { env: { TZ: 'Europe/Madrid' } } })
