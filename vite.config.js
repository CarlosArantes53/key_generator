import { defineConfig } from 'vite'

function inlineEntryCss() {
  const inlined = new Set()
  return {
    name: 'inline-entry-css',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html
      const linkRegex = /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+\.css)["'][^>]*>\s*/gi

      const nextHtml = html.replace(linkRegex, (fullTag, href) => {
        const cleanHref = href.split('?')[0]
        const match = Object.entries(ctx.bundle).find(
          ([fileName, asset]) =>
            asset.type === 'asset' &&
            fileName.endsWith('.css') &&
            (cleanHref.endsWith(`/${fileName}`) || cleanHref.endsWith(fileName))
        )
        if (!match) return fullTag
        const [fileName, asset] = match
        const cssText =
          typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8')
        inlined.add(fileName)
        return `<style>${cssText}</style>\n    `
      })

      for (const fileName of inlined) {
        delete ctx.bundle[fileName]
        // Sem isto, os módulos que importam a entrada pedem o CSS apagado antes de abrir e falham com 404
        for (const chunk of Object.values(ctx.bundle)) {
          chunk.viteMetadata?.importedCss.delete(fileName)
        }
      }
      return nextHtml
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          for (const fileName of inlined) {
            if (chunk.type === 'chunk' && chunk.code.includes(fileName)) {
              this.error(`${chunk.fileName} ainda depende de ${fileName}, que foi embutido no HTML.`)
            }
          }
        }
      },
    },
  }
}

export default defineConfig({
  base: '/key_generator/',
  plugins: [inlineEntryCss()],
  oxc: {
    jsx: {
      runtime: 'automatic',
      importSource: 'preact',
    },
  },
  resolve: {
    alias: {
      react: 'preact/compat',
      'react-dom/test-utils': 'preact/test-utils',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    },
  },
  build: {
    target: 'es2022',
  },
  // O worker de conversão carrega o OpenCascade sob demanda, o que exige módulos ES
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    include: ['occt-import-js'],
  },
})
