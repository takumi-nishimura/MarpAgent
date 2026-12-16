// Marp plugin: GitHub-flavored alert syntax for callouts.
//
//   > [!NOTE]
//   > Body text.
//
// becomes
//
//   <div class="note">
//   <p>Body text.</p>
//   </div>
//
// The plugin is type-agnostic: an uppercase identifier or a marker with a custom title between `[!` and `]`
// is lowercased and emitted as the div's class. The five GFM types
// (NOTE, TIP, IMPORTANT, WARNING, CAUTION) are already styled in
// themes/src/_shared/_callouts.css; additional types can be styled by
// extending that file.

const ALERT_LINE_RE = /^\[!([a-z][a-z0-9_-]*)\](?:[ \t]+(.*))?$/i

function findMatchingBlockquoteClose(tokens, openIdx) {
  let depth = 0
  for (let i = openIdx; i < tokens.length; i += 1) {
    const t = tokens[i]
    if (t.type === 'blockquote_open') {
      depth += 1
    } else if (t.type === 'blockquote_close') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

const marpGithubAlertsPlugin = (md) => {
  md.core.ruler.after('block', 'github_alerts', (state) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i += 1) {
      const open = tokens[i]
      if (open.type !== 'blockquote_open') continue

      const pOpen = tokens[i + 1]
      const pInline = tokens[i + 2]
      const pClose = tokens[i + 3]
      if (
        !pOpen ||
        pOpen.type !== 'paragraph_open' ||
        !pInline ||
        pInline.type !== 'inline' ||
        !pClose ||
        pClose.type !== 'paragraph_close'
      ) {
        continue
      }

      const lines = pInline.content.split('\n')
      const match = ALERT_LINE_RE.exec(lines[0])
      if (!match || (!match[2]?.trim() && match[1] !== match[1].toUpperCase())) continue

      const closeIdx = findMatchingBlockquoteClose(tokens, i)
      if (closeIdx < 0) continue

      const type = match[1].toLowerCase()
      if (type === 'internal') continue
      const title = match[2]?.trim()
      const restContent = lines.slice(1).join('\n').replace(/^\n+/, '')

      open.type = 'github_alert_open'
      open.tag = 'div'
      open.attrSet('class', title ? `${type} callout-titled` : type)
      if (title) open.meta = { ...open.meta, calloutTitle: title }

      const close = tokens[closeIdx]
      close.type = 'github_alert_close'
      close.tag = 'div'

      if (restContent === '') {
        tokens.splice(i + 1, 3)
      } else {
        pInline.content = restContent
        if (Array.isArray(pInline.children)) pInline.children.length = 0
      }
    }
  })

  md.renderer.rules.github_alert_open = (tokens, idx, _options, _env, self) => {
    const token = tokens[idx]
    const title = token.meta?.calloutTitle
    const heading = title ? `<div class="callout-title">${md.utils.escapeHtml(title)}</div>\n` : ''
    return `<div${self.renderAttrs(token)}>\n${heading}`
  }
  md.renderer.rules.github_alert_close = () => '</div>\n'
}

module.exports = marpGithubAlertsPlugin
