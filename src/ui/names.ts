/** The name the game looks for. Browsers and people add to it: "NR0000 (1).sl2", "NR0000 - Copy.sl2", "NR0000-original-2026-12-23.sl2". */
export const gameName = (name: string) => {
  const kind = /\.(sl2|co2)(?![a-z0-9])/i.exec(name)
  return kind ? `NR0000${kind[0].toLowerCase()}` : name.replace(/ \(\d+\)(?=\.[^.]*$)/, '')
}
