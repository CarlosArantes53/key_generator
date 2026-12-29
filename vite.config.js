import { defineConfig } from 'vite'

function inlineEntryCss() {
  return {
    name: 'inline-entry-css',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html
      const linkRegex = /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+\.css)["'][^>]*>\s*/gi
      const toDelete = []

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
        toDelete.push(fileName)
        return `<style>${cssText}</style>\n    `
      })

      for (const fileName of toDelete) {
        delete ctx.bundle[fileName]
      }
      return nextHtml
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
