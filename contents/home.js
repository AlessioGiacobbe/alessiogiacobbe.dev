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
    ]
  },
  {
    name: "things_i_did",
    // `icon` (optional) goes beside the title; a link's `label` names it for screen readers when its icon doesn't say where it goes
    items: [
      {
        title: "squeeze",
        description: "squeeze_descr",
        icon: "lemon",
        links: [{ icon: "lemon", label: "itch.io", link: "https://alessiogiacobbe.itch.io/squeeze" }]
      },
      {
        title: "gravity_swinger",
        description: "gravity_swinger_descr",
        icon: "ship",
        links: [{ icon: "ship", label: "itch.io", link: "https://alessiogiacobbe.itch.io/gravity-swinger" }]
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
        title: "noo",
        description: "noo_descr",
        links: [{ icon: "arrowUpRight", link: "https://noo.eu/" }]
      },
      {
        title: "typephp",
        description: "typephp_descr",
        links: [{ icon: "github", link: "https://github.com/swoole/typephp" }]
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
        title: "isaac_leaderboard",
        description: "isaac_leaderboard_descr",
        links: [
          { icon: "github",       link: "https://github.com/AlessioGiacobbe/IsaacLeaderboard-Frontend" },
          { icon: "arrowUpRight", link: "https://isaac.alessiogiacobbe.dev/" }
        ]
      },
      {
        title: "betamicroprocessor",
        description: "betamicroprocessor_descr",
        links: [{ icon: "github", link: "https://github.com/AlessioGiacobbe/BetaMp-2017" }]
      }
    ]
  },
  {
    name: "where_i_have_worked",
    items: [
      {
        title: "Reset energia", since: "01/05/2025", role: "lead Backend Developer", url: "https://resetenergia.it/",
        details: [
          "reset_detail_1",
          "reset_detail_2",
        ]
      },
      {
        title: "onpage", since: "01/09/2023", end: "01/05/2025", role: "Full Stack Developer", url: "https://onpage.it/",
        details: [
          "onpage_detail_1",
          "onpage_detail_2",
        ]
      },
      {
        title: "finsa", since: "01/01/2022", end: "01/09/2023", role: "Full Stack Developer", url: "https://finsa.it/it",
        details: [
          "finsa_detail_1",
          "finsa_detail_2",
        ]
      },
      {
        title: "gaslini", since: "09/01/2020", end: "01/01/2022", role: "Full Stack Developer", url: "https://www.gaslini.org/",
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
