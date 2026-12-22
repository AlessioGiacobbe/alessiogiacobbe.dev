export const sectionsItems = [
  {
    name: "things_i_work_with",
    items: [
      { title: "laravel",    iconName: "laravel",    since: "09/01/2020" },
      { title: "postgresql", iconName: "postgresql", since: "01/01/2021" },
      { title: "rust",       iconName: "rust",       since: "01/10/2022" },
      { title: "react",      iconName: "react",      since: "06/01/2020" },
      { title: "typescript", iconName: "typescript", since: "06/01/2020" },
      { title: "tailwind",   iconName: "tailwind",   since: "01/01/2021" },
      { title: "docker",     iconName: "docker",     since: "01/01/2022" },
      { title: "redis",      iconName: "redis",      since: "01/06/2022" },
      { title: "next-js",    iconName: "next",       since: "04/01/2022" },
      { title: "kubernetes", iconName: "kubernetes", since: "01/01/2022" },
      { title: "node",         iconName: "node",       since: "01/08/2020" },
      { title: "swift",        iconName: "swift",      since: "06/02/2025" },
      { title: "react-native", iconName: "react",      since: "25/04/2026" },
      { title: "rabbitmq",     iconName: "rabbitmq",   since: "21/07/2026" },
      { title: "cloudflare",   iconName: "cloudflare", since: "06/08/2026" },
    ]
  },
  {
    name: "things_i_did",
    // `icon` (optional) goes beside the title
    items: [
      {
        title: "gravity_swinger",
        description: "gravity_swinger_descr",
        icon: "ship",
        links: [{ icon: "itch", link: "https://alessiogiacobbe.itch.io/gravity-swinger" }]
      },
      {
        title: "formarsi_bene",
        description: "formarsi_bene_descr",
        links: [
          { icon: "googlePlay", link: "https://play.google.com/store/apps/details?id=com.benesrl.formarsibene" },
          { icon: "appStore",   link: "https://apps.apple.com/us/app/formarsi-bene/id6742651719" }
        ]
      },
      {
        title: "typephp",
        description: "typephp_descr",
        links: [{ icon: "github", link: "https://github.com/swoole/typephp/pulls?q=is%3Apr+is%3Amerged+author%3AAlessioGiacobbe" }]
      },
      {
        title: "laravel_pest",
        description: "laravel_pest_descr",
        links: [{ icon: "github", link: "https://github.com/laravel/framework/pull/61023" }]
      },
      {
        title: "foldd",
        description: "foldd_descr",
        links: [
          { icon: "googlePlay",   link: "https://play.google.com/store/apps/details?id=com.foldd.app" },
          { icon: "appStore",     link: "https://apps.apple.com/app/id6771357335" },
          { icon: "arrowUpRight", link: "https://foldd.app/" }
        ]
      },
      {
        title: "this_site",
        description: "this_site_descr",
        links: [{ icon: "github", link: "https://github.com/AlessioGiacobbe/alessiogiacobbe.dev" }]
      },
      {
        title: "ruve",
        description: "ruve_descr",
        links: [{ icon: "github", link: "https://github.com/AlessioGiacobbe/RuVe" }]
      },
      {
        title: "pogboy",
        description: "pogboy_descr",
        links: [{ icon: "github", link: "https://github.com/AlessioGiacobbe/PogBoy" }]
      },
      {
        title: "betamicroprocessor",
        description: "betamicroprocessor_descr",
        links: [
          { icon: "github",       link: "https://github.com/AlessioGiacobbe/BetaMp-2017" },
          { icon: "arrowUpRight", link: "https://rom-writer.alessiogiacobbe.dev/" }
        ]
      }
    ]
  },
  {
    // each job is a game card in the scene: `color` is its label's band (and the name, without a logo), `logo` (optional,
    // a path under public/: the company's own, from its site) replaces the name, on `logoBg` (default white).
    // `icon` is the company's square site icon, shown like a game's icon in the work list and banner, on `iconBg` (default white).
    // `cart`: its Game Boy cartridge's plastic, one the real ones came in (muted: grey, black, the special editions' blue, green,
    // red, yellow, the clear ones' tints), the nearest to the company's colours
    name: "where_i_have_worked",
    items: [
      {
        title: "Reset energia", cart: "#45599a", color: "#6d67ff", logo: "/logos/reset.png", logoBg: "#6d67ff", icon: "/logos/reset.png", since: "01/05/2025", role: "lead Backend Developer", url: "https://resetenergia.it/",
        details: [
          "reset_detail_1",
          "reset_detail_5",
          "reset_detail_6",
          "reset_detail_3",
          "reset_detail_2",
          "reset_detail_7",
          "reset_detail_4",
        ]
      },
      {
        title: "onpage", cart: "#4f8757", color: "#52ca7c", logo: "/logos/onpage.svg", icon: "/logos/onpage-icon.png", iconBg: "#1f2328", since: "01/09/2023", end: "01/05/2025", role: "Full Stack Developer", url: "https://onpage.it/",
        details: [
          "onpage_detail_1",
          "onpage_detail_2",
        ]
      },
      {
        title: "finsa", cart: "#2f3033", color: "#0d0e0e", logo: "/logos/finsa.svg", icon: "/logos/finsa-icon.png", since: "01/01/2022", end: "01/09/2023", role: "Full Stack Developer", url: "https://finsa.it/it",
        details: [
          "finsa_detail_1",
          "finsa_detail_2",
        ]
      },
      {
        title: "gaslini", cart: "#86a7bd", color: "#1d1d1b", logo: "/logos/gaslini.svg", logoBg: "#a2bed2", icon: "/logos/gaslini-icon.png", since: "09/01/2020", end: "01/01/2022", role: "Full Stack Developer", url: "https://www.gaslini.org/",
        details: [
          "gaslini_detail_1",
          "gaslini_detail_2",
        ]
      },
    ]
  },
  {
    name: "certifications",
    items: [
      { title: "AZ-900", role: "Microsoft Azure Fundamentals" }
    ]
  }
]
