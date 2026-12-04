/**
 * The scenario of this page load, read from the query string. Every page is seeded afresh on
 * load (nothing persists between loads), so a URL always shows the same thing.
 *
 *   state=signed-in | signed-out | no-key | empty-library      presets (default signed-in)
 *   account=in|out  key=set|none|invalid  library=full|empty   override one part of the preset
 *   site=on|off                  website access (permission) granted or not
 *   disclosure=pending           the first-send data disclosure has not been accepted yet
 *   setup=new                    onboarding not completed
 *   tab=web|pdf|restricted       what the popup believes the active tab is
 *   ai=ok|slow|stall|ratelimit|badkey|offline|badjson|empty|forbidden   Groq behaviour
 *   api=ok|offline|slow          Clavis API behaviour (sync, usage, files)
 *   signin=ok|cancel|fail|unverified|slow   outcome of "Sign in with Google"
 *   latency=<ms>                 delay added to every background reply
 *   fail=TYPE[:CODE],...         make the background answer TYPE with an error (default INTERNAL_ERROR)
 *   nobg=1                       the background never answers (shows "no response" states)
 *   notice=session-ended         signed-out banner "your session ended"
 *   perm=pending|denied|error    the answer to Chrome's "allow access to all websites" prompt
 *   inject=noaccess|fail        what "Explain on this page" (popup) runs into
 *   idb=slow|fail                the local database opens slowly / fails (library loading and error states)
 *   features=grammar             turn on the Grammar tab (a flag that is OFF in the shipped build)
 *   pdf=<name>                   reader: open a sample file (attention, maps, encrypted, corrupt, image-only, links, long, toolarge, notpdf)
 *   do=step~step                 scripted clicks/typing after load (see preview/steps.ts)
 *   voices=none                  no speech voices installed
 */
const q = new URLSearchParams(location.search);

const PRESETS = {
  'signed-in': { account: 'in', key: 'set', library: 'full' },
  'signed-out': { account: 'out', key: 'set', library: 'full' },
  'no-key': { account: 'out', key: 'none', library: 'full' },
  'empty-library': { account: 'in', key: 'set', library: 'empty' },
} as const;
export type PresetName = keyof typeof PRESETS;

const presetName = (q.get('state') as PresetName | null) ?? 'signed-in';
const preset = PRESETS[presetName] ?? PRESETS['signed-in'];
const pick = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  const value = q.get(name);
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
};

export const scenario = {
  preset: presetName,
  account: pick('account', ['in', 'out'], preset.account),
  key: pick('key', ['set', 'none', 'invalid'], preset.key),
  library: pick('library', ['full', 'empty'], preset.library),
  site: pick('site', ['on', 'off'], 'on'),
  disclosure: pick('disclosure', ['accepted', 'pending'], 'accepted'),
  setup: pick('setup', ['done', 'new'], 'done'),
  tab: pick('tab', ['web', 'pdf', 'restricted'], 'web'),
  ai: pick(
    'ai',
    ['ok', 'slow', 'stall', 'ratelimit', 'badkey', 'offline', 'badjson', 'empty', 'forbidden'],
    'ok',
  ),
  api: pick('api', ['ok', 'offline', 'slow'], 'ok'),
  signin: pick('signin', ['ok', 'cancel', 'fail', 'unverified', 'slow'], 'ok'),
  latency: Math.min(Math.max(Number(q.get('latency') ?? 0) || 0, 0), 30_000),
  fail: new Map(
    (q.get('fail') ?? '')
      .split(',')
      .filter(Boolean)
      .map((entry) => {
        const [type = '', code = 'INTERNAL_ERROR'] = entry.split(':');
        return [type, code] as const;
      }),
  ),
  nobg: q.get('nobg') === '1',
  notice: q.get('notice'),
  voices: pick('voices', ['some', 'none'], 'some'),
  perm: pick('perm', ['ok', 'pending', 'denied', 'error'], 'ok'),
  inject: pick('inject', ['ok', 'noaccess', 'fail'], 'ok'),
  idb: pick('idb', ['ok', 'slow', 'fail'], 'ok'),
  params: q,
};

/** The query parameters that carry the scenario, to keep when moving between preview pages. */
export const SCENARIO_PARAMS = [
  'state',
  'account',
  'key',
  'library',
  'site',
  'disclosure',
  'setup',
  'tab',
  'ai',
  'api',
  'signin',
  'latency',
  'fail',
  'nobg',
  'notice',
  'voices',
  'inject',
  'perm',
  'idb',
  'features',
] as const;

export function scenarioQuery(): string {
  const next = new URLSearchParams();
  for (const name of SCENARIO_PARAMS) {
    const value = q.get(name);
    if (value !== null) next.set(name, value);
  }
  return next.toString();
}
