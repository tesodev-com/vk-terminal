// Tanıtım sayfasını üretir: node site/build.mjs
// Her dil kendi adresinde, içeriği hazır HTML olarak durur; arama motorları betik çalıştırmadan okuyabilir.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const here = new URL('.', import.meta.url)
const docs = new URL('../docs/', here)
const page = readFileSync(new URL('page.html', here), 'utf8')
const { version } = JSON.parse(readFileSync(new URL('../package.json', here), 'utf8'))
const site = 'https://tesodev-com.github.io/vk-terminal/'
const repo = 'https://github.com/tesodev-com/vk-terminal'
const dl = repo + '/releases/latest/download/vk-terminal-'

const langs = {
  en: {
    path: '', locale: 'en_US',
    title: 'VK Terminal: a terminal with files, SSH and Git beside it',
    desc: 'Free, open source terminal for macOS and Linux. A file manager, editor, Git and SSH tools sit beside a real shell and show the same folder.',
    alt: 'VK Terminal showing a folder next to the terminal',
    features: ['File manager in sync with the shell', 'SSH connections, keys and saved servers', 'File transfer by drag and drop', 'Text editor', 'Git changes, branches and history', 'Forms that build shell commands', 'Processes, services, logs, disks and network traffic', 'zip, tar, 7z and rar archives', 'Browser that can go through an SSH server', 'MCP server with approval for each command'],
    faq: [
      ['What is VK Terminal?', 'VK Terminal is a free, open source terminal app for macOS and Linux with a graphical desktop next to the shell. The desktop has a file manager, editor, Git, SSH tools, a browser and system screens, and it always shows the folder the shell is in.'],
      ['Which systems does it run on?', 'macOS 14 or later on Apple and Intel chips, and Linux on Intel/AMD (x64) and ARM (arm64). Linux packages come as .deb, .rpm and .AppImage. There is no Windows version yet.'],
      ['Do I have to give up my shell?', 'No. Each tab runs the shell you already use, with your own settings. zsh, bash, fish and sh are supported.'],
      ['Can I manage a server with it?', 'Yes. Open an SSH tab and the file manager, editor, logs, services and disks work on that server. You can copy files by dragging them, also between two servers.'],
      ['Does it collect my data?', 'No. It has no telemetry and needs no account. Command history stays on your computer.'],
      ['Is it really free?', 'Yes. It is published by Tesodev under the MIT license, so you can also use it at work and change the code.'],
    ],
  },
  tr: {
    path: 'tr/', locale: 'tr_TR',
    title: 'VK Terminal: dosya yöneticisi, SSH ve Git yanında duran terminal',
    desc: 'macOS ve Linux için ücretsiz, açık kaynak terminal. Dosya yöneticisi, editör, Git ve SSH araçları gerçek bir kabuğun yanında durur, aynı klasörü gösterir.',
    alt: 'VK Terminal, terminalin yanında bir klasörü gösteriyor',
    features: ['Kabukla eşzamanlı dosya yöneticisi', 'SSH bağlantıları, anahtarları ve kayıtlı sunucular', 'Sürükleyip bırakarak dosya aktarma', 'Metin editörü', 'Git değişiklikleri, dalları ve geçmişi', 'Kabuk komutu oluşturan formlar', 'Süreçler, servisler, günlükler, diskler ve ağ trafiği', 'zip, tar, 7z ve rar arşivleri', 'SSH sunucusu üzerinden çıkabilen tarayıcı', 'Her komutta onay isteyen MCP sunucusu'],
    faq: [
      ['VK Terminal nedir?', 'VK Terminal, macOS ve Linux için ücretsiz ve açık kaynak bir terminal uygulamasıdır. Kabuğun yanında grafik bir masaüstü bulunur: dosya yöneticisi, editör, Git, SSH araçları, tarayıcı ve sistem ekranları. Masaüstü hep kabuğun bulunduğu klasörü gösterir.'],
      ['Hangi sistemlerde çalışır?', 'Apple ve Intel çipli Mac\'lerde macOS 14 ve sonrası; Intel/AMD (x64) ve ARM (arm64) işlemcilerde Linux. Linux paketleri .deb, .rpm ve .AppImage olarak gelir. Windows sürümü henüz yok.'],
      ['Kullandığım kabuğu bırakmam gerekir mi?', 'Hayır. Her sekme zaten kullandığın kabuğu kendi ayarlarınla açar. zsh, bash, fish ve sh desteklenir.'],
      ['Sunucumu bununla yönetebilir miyim?', 'Evet. SSH sekmesi açınca dosya yöneticisi, editör, günlükler, servisler ve diskler o sunucuda çalışır. Dosyaları sürükleyerek kopyalayabilirsin, iki sunucu arasında da.'],
      ['Verilerimi topluyor mu?', 'Hayır. Kullanım verisi göndermez, hesap istemez. Komut geçmişi bilgisayarında kalır.'],
      ['Gerçekten ücretsiz mi?', 'Evet. Tesodev tarafından MIT lisansıyla yayınlanır; iş yerinde de kullanabilir, kodunu değiştirebilirsin.'],
    ],
  },
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const alternates = Object.entries(langs).map(([l, v]) => [l, site + v.path]).concat([['x-default', site]])

function head(l) {
  const v = langs[l], url = site + v.path, other = langs[l === 'en' ? 'tr' : 'en']
  const org = { '@type': 'Organization', '@id': 'https://github.com/tesodev-com#org', name: 'Tesodev', url: 'https://github.com/tesodev-com' }
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      org,
      {
        '@type': 'SoftwareApplication', '@id': site + '#app', name: 'VK Terminal', description: v.desc, url,
        applicationCategory: 'DeveloperApplication', operatingSystem: 'macOS 14+, Linux', softwareVersion: version,
        isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        license: 'https://opensource.org/license/mit', downloadUrl: repo + '/releases/latest', sameAs: repo,
        image: site + 'img/icon.png', screenshot: ['files', 'ssh', 'git', 'commands'].map((f) => `${site}img/${f}.png`),
        featureList: v.features,
        author: { '@id': org['@id'] }, publisher: { '@id': org['@id'] },
      },
      { '@type': 'WebPage', '@id': url, url, name: v.title, description: v.desc, inLanguage: l, about: { '@id': site + '#app' } },
      {
        '@type': 'FAQPage', '@id': url + '#faq', inLanguage: l,
        mainEntity: v.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  }
  return [
    `<title>${esc(v.title)}</title>`,
    `<meta name="description" content="${esc(v.desc)}">`,
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    '<meta name="theme-color" content="#12241e">',
    `<link rel="canonical" href="${url}">`,
    ...alternates.map(([h, u]) => `<link rel="alternate" hreflang="${h}" href="${u}">`),
    `<link rel="sitemap" type="application/xml" href="${site}sitemap.xml">`,
    ...Object.entries({
      type: 'website', site_name: 'VK Terminal', title: v.title, description: v.desc, url,
      locale: v.locale, 'locale:alternate': other.locale,
      image: site + 'img/files.png', 'image:width': '1920', 'image:height': '1200', 'image:alt': v.alt,
    }).map(([k, c]) => `<meta property="og:${k}" content="${esc(c)}">`),
    '<meta name="twitter:card" content="summary_large_image">',
    `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
  ].join('\n')
}

for (const [i, l] of Object.keys(langs).entries()) {
  const v = langs[l], fill = {
    head: head(l), dl,
    root: l === 'en' ? '' : '../',
    other: l === 'en' ? 'tr/' : '../',
    faq: v.faq.map(([q, a]) => `      <h3>${esc(q)}</h3>\n      <p>${esc(a)}</p>`).join('\n'),
  }
  const html = page
    .replace(/\[\[(.*?)\|\|(.*?)\]\]/g, (_, ...t) => t[i])
    .replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k])
  mkdirSync(new URL(v.path, docs), { recursive: true })
  writeFileSync(new URL(v.path + 'index.html', docs), html)
}

// /en/ yazan da İngilizce sayfayı bulsun
mkdirSync(new URL('en/', docs), { recursive: true })
writeFileSync(new URL('en/index.html', docs), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>VK Terminal</title>
<link rel="canonical" href="${site}">
<meta http-equiv="refresh" content="0; url=../">
<a href="../">VK Terminal</a>
</html>
`)

writeFileSync(new URL('sitemap.xml', docs), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${Object.values(langs).map((v) => `  <url>
    <loc>${site + v.path}</loc>
${alternates.map(([h, u]) => `    <xhtml:link rel="alternate" hreflang="${h}" href="${u}"/>`).join('\n')}
  </url>`).join('\n')}
</urlset>
`)

const e = langs.en
writeFileSync(new URL('llms.txt', docs), `# VK Terminal

> ${e.desc}

${e.faq.map(([q, a]) => `## ${q}\n\n${a}`).join('\n\n')}

## Links

- [Website](${site}) and [Turkish version](${site}tr/)
- [Source code](${repo})
- [Download](${repo}/releases/latest)
- [Security notes](${repo}/blob/main/SECURITY.md)
- [Contributing](${repo}/blob/main/CONTRIBUTING.md)
`)
