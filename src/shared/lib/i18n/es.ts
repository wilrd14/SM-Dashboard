/** Spanish UI copy. All user-visible strings live here. */
export const es = {
  appName: 'SM-Dashboard',
  skipToContent: 'Saltar al contenido',
  nav: {
    dashboard: 'Dashboard',
    posts: 'Publicaciones',
    accounts: 'Cuentas',
    settings: 'Ajustes',
    more: 'Más',
    main: 'Navegación principal',
    bottom: 'Navegación inferior',
  },
  topbar: {
    notifications: 'Notificaciones',
    userMenu: 'Menú de usuario',
    openSettings: 'Ajustes',
    signOut: 'Cerrar sesión',
  },
  auth: {
    unauthorized:
      'No tienes acceso a SM-Dashboard. Entra desde el enlace protegido por Cloudflare Access.',
    misconfigured:
      'SM-Dashboard no está bien configurado. Revisa las variables de Cloudflare Access.',
  },
  platforms: {
    instagram: 'Instagram',
    facebook: 'Facebook',
    x: 'X',
    linkedin: 'LinkedIn',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    mock: 'Demo (mock)',
  },
  status: {
    active: 'Activa',
    syncing: 'Sincronizando…',
    needs_reconnect: 'Requiere reconexión',
    error: 'Error',
  },
  notifications: {
    accountNeedsReauth: (handle: string, platform: string) =>
      `La cuenta ${handle} de ${platform} requiere reconexión.`,
  },
  metrics: {
    followers: {
      label: 'Seguidores',
      definition: 'Personas que siguen tus cuentas al final del periodo, sumando todas.',
    },
    impressions: {
      label: 'Impresiones',
      definition: 'Veces que se mostró tu contenido, contando las repeticiones.',
    },
    reach: { label: 'Alcance', definition: 'Personas distintas que vieron tu contenido.' },
    engagements: {
      label: 'Interacciones',
      definition: 'Suma de me gusta, comentarios, compartidos y guardados que informa cada red.',
    },
    engagementRate: {
      label: 'Tasa de interacción',
      definition: 'Interacciones entre alcance (o entre impresiones si la red no da alcance).',
    },
    unavailable: 'No disponible',
    whatIs: (label: string) => `Qué es ${label}`,
    up: 'Sube',
    down: 'Baja',
    flat: 'Sin cambios',
  },
  chart: {
    showTable: 'Ver como tabla',
    hideTable: 'Ocultar tabla',
    legend: 'Red destacada',
    seriesLegend: 'Serie destacada',
    date: 'Fecha',
  },
  syncStatus: {
    label: 'Estado de sincronización',
    synced: 'Sincronizado',
    upToDate: (ok: number, total: number) => `${ok} de ${total} al día`,
    never: 'Sin sincronizar',
    allOk: 'Todas las cuentas están al día.',
    affected: 'Cuentas con avisos:',
    justNow: 'hace un momento',
  },
  actions: {
    cancel: 'Cancelar',
    confirm: 'Confirmar',
    close: 'Cerrar',
    retry: 'Reintentar',
  },
  pages: {
    dashboard: {
      title: 'Dashboard',
      placeholder: 'El resumen de métricas aparecerá aquí.',
      rangeTitle: (days: number) => `Últimos ${days} días`,
      rangeOption: (days: number) => `${days} días`,
      rangeLabel: 'Rango',
      platformsLabel: 'Redes',
      allPlatforms: 'Todas las redes',
      somePlatforms: (count: number) => (count === 1 ? '1 red' : `${count} redes`),
      exportCsv: 'Exportar CSV',
      comparison: (days: number) => `vs los ${days} días anteriores`,
      chartTitle: (metric: string) => `${metric} por día`,
      chartSummary: (metric: string, period: string, total: string, trend: string) =>
        `${metric} por día, ${period}. Total: ${total}. Tendencia: ${trend}.`,
      trend: { up: 'sube', down: 'baja', flat: 'estable' },
      byAccount: 'Por cuenta',
      columns: {
        account: 'Cuenta',
        platform: 'Red',
        followers: 'Seguidores',
        engagements: 'Interacciones',
        rate: 'Tasa',
      },
      empty: {
        title: 'Aún no hay cuentas conectadas',
        description: 'Aún no hay cuentas conectadas. Conecta tu primera red para ver sus métricas.',
        action: 'Conectar cuenta',
      },
      noData: 'No hay datos en este periodo. Prueba con un rango más amplio.',
      loadError: 'No pudimos cargar estas métricas.',
      reauth: (platform: string, handle: string) =>
        `${platform} · ${handle} necesita que vuelvas a conectarla para seguir sincronizando.`,
      reconnect: 'Reconectar',
    },
    accounts: {
      title: 'Cuentas',
      placeholder: 'Las cuentas conectadas aparecerán aquí.',
    },
    accountDetail: {
      title: 'Detalle de cuenta',
      placeholder: 'Las series y mejores publicaciones de esta cuenta aparecerán aquí.',
      backToAccounts: 'Volver a cuentas',
      profileLink: 'Ver perfil',
      opensNewTab: '(se abre en una pestaña nueva)',
      lastSync: (when: string) => `Última sincronización: ${when}`,
      avatar: (name: string) => `Avatar de ${name}`,
      followersChart: 'Seguidores por día',
      reachChart: 'Impresiones y alcance por día',
      engagementsChart: 'Interacciones por día',
      followersSummary: (period: string, latest: string, trend: string) =>
        `Seguidores por día, ${period}. Último valor: ${latest}. Tendencia: ${trend}.`,
      reachSummary: (period: string, impressions: string, reach: string, trend: string) =>
        `Impresiones y alcance por día, ${period}. Impresiones: ${impressions}. Alcance: ${reach}. Tendencia de impresiones: ${trend}.`,
      engagementsSummary: (period: string, total: string, trend: string) =>
        `Interacciones por día, ${period}. Total: ${total}. Tendencia: ${trend}.`,
      topPosts: 'Mejores publicaciones',
      topPostsHint: 'Las 5 publicaciones del periodo con mayor tasa de interacción.',
      rate: 'Tasa de interacción',
      viewOn: (platform: string) => `Ver en ${platform}`,
      noCaption: 'Sin texto',
      thumbnail: 'Miniatura de la publicación',
      noPostsTitle: 'Sin publicaciones en este periodo',
      noPosts: 'No hay publicaciones en este periodo. Prueba con un rango más amplio.',
      notFoundTitle: 'No encontramos esta cuenta',
      notFoundDescription:
        'La cuenta no existe o ya no está conectada. Revisa tus cuentas conectadas.',
    },
    posts: {
      title: 'Publicaciones',
      placeholder: 'Las publicaciones sincronizadas aparecerán aquí.',
    },
    settings: {
      title: 'Ajustes',
      placeholder: 'El perfil, la zona horaria y el tema se configurarán aquí.',
    },
  },
} as const;
