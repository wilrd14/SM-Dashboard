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
    },
    accounts: {
      title: 'Cuentas',
      placeholder: 'Las cuentas conectadas aparecerán aquí.',
    },
    accountDetail: {
      title: 'Detalle de cuenta',
      placeholder: 'Las series y mejores publicaciones de esta cuenta aparecerán aquí.',
    },
    posts: {
      title: 'Publicaciones',
      description: 'Publicaciones sincronizadas con sus métricas de rendimiento.',
      empty:
        'Aún no hay publicaciones sincronizadas. Aparecerán aquí tras la próxima sincronización.',
      filteredEmpty: 'Ninguna publicación coincide con estos filtros.',
      filteredEmptyDescription:
        'Prueba con otros filtros o quítalos para ver todas las publicaciones.',
      clearFilters: 'Quitar filtros',
      filterPlatform: 'Red',
      allPlatforms: 'Todas las redes',
      filterAccount: 'Cuenta',
      allAccounts: 'Todas las cuentas',
      applyFilters: 'Aplicar filtros',
      date: 'Fecha',
      account: 'Cuenta',
      excerpt: 'Extracto',
      impressions: 'Impresiones',
      engagements: 'Interacciones',
      rate: 'Tasa',
      publishedAt: (date: string) => `Publicado el ${date}`,
      noCaption: 'Sin texto',
      unavailable: 'No disponible',
      page: (current: number, total: number) => `Página ${current} de ${total}`,
      previous: 'Página anterior',
      next: 'Página siguiente',
      sortByDate: 'Ordenar por fecha',
      sortByRate: 'Ordenar por tasa',
      error: 'No pudimos cargar estas métricas.',
      retry: 'Reintentar',
    },
    settings: {
      title: 'Ajustes',
      placeholder: 'El perfil, la zona horaria y el tema se configurarán aquí.',
    },
  },
} as const;
