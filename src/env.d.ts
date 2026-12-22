import 'react'

declare module 'react' {
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined
  }
}

declare module '*?url' {
  const url: string
  export default url
}
declare module '*?inline' {
  const data: string
  export default data
}
