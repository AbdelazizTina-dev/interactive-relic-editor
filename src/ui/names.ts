/** The game picks the save by its ending: .sl2 is the plain game, .co2 is Seamless Co-op. Both hold the same data. */
export const KINDS = { sl2: 'The game', co2: 'Seamless Co-op' } as const
export type Kind = keyof typeof KINDS

export const kindOf = (name: string) => (/\.(sl2|co2)(?![a-z0-9])/i.exec(name)?.[1]!.toLowerCase() as Kind | undefined) ?? null
/** The Daybreak mod gives effects another meaning, so the names and rules here would mislead. */
export const isDaybreak = (name: string) => /\.db2(?![a-z0-9])/i.test(name)

/** The name the game looks for. Browsers and people add to it: "NR0000 (1).sl2", "NR0000 - Copy.sl2", "NR0000-original-2026-12-23.sl2". */
export const gameName = (name: string, kind = kindOf(name)) => (kind ? `NR0000.${kind}` : name.replace(/ \(\d+\)(?=\.[^.]*$)/, ''))
