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
    syncFailed: (handle: string, platform: string) =>
      `No se pudieron sincronizar las métricas de ${handle} (${platform}).`,
  },
  actions: {
    cancel: 'Cancelar',
    confirm: 'Confirmar',
    close: 'Cerrar',
    retry: 'Reintentar',
  },
  accounts: {
    subtitle: 'Gestiona tus redes conectadas y su sincronización.',
    connectAccount: 'Conectar cuenta',
    connectDialog: {
      title: 'Conectar cuenta',
      description: 'Elige una red social para autorizar el acceso de solo lectura a tus métricas.',
      notConfigured: 'No configurada',
      connectAction: 'Conectar',
    },
    empty: {
      title: 'Aún no hay cuentas conectadas',
      description: 'Aún no hay cuentas conectadas. Conecta tu primera red para ver sus métricas.',
      cta: 'Conectar cuenta',
    },
    error: {
      title: 'No pudimos cargar tus cuentas',
      description: 'Ocurrió un problema al consultar las cuentas conectadas. Inténtalo de nuevo.',
    },
    card: {
      menuLabel: (name: string) => `Acciones de ${name}`,
      viewDetail: 'Ver detalle',
      neverSynced: 'Sin sincronizar',
      lastSynced: (relative: string) => `Sincronizada ${relative}`,
      syncNow: 'Sincronizar ahora',
      syncing: 'Sincronizando…',
      syncCooldown: (minutes: number) => `Disponible en ${minutes} min`,
      reconnect: 'Reconectar',
      disconnect: 'Desconectar',
      needsReauthHint: 'Vuelve a conectarla para seguir sincronizando.',
    },
    disconnectDialog: {
      title: (name: string) => `¿Desconectar ${name}?`,
      description: 'Se borrarán sus métricas y su historial de publicaciones.',
      confirm: 'Desconectar',
    },
    toasts: {
      connected: 'Cuenta conectada. Sincronizando sus métricas…',
      disconnected: 'Cuenta desconectada.',
      disconnectError: 'No se pudo desconectar la cuenta. Inténtalo de nuevo.',
      syncSuccess: 'Sincronización completada.',
      syncErrors: {
        RATE_LIMITED: 'Ya se sincronizó hace poco. Podrás volver a intentarlo en unos minutos.',
        NOT_FOUND: 'No encontramos esta cuenta. Recarga la página e inténtalo de nuevo.',
        VALIDATION: 'No pudimos validar la solicitud de sincronización.',
        UNAUTHORIZED:
          'No tienes acceso a SM-Dashboard. Entra desde el enlace protegido por Cloudflare Access.',
        PROVIDER_AUTH:
          'La red rechazó la autorización. Vuelve a conectar la cuenta para seguir sincronizando.',
        PROVIDER_TEMPORARY: 'La red tuvo un fallo temporal. Inténtalo de nuevo en unos minutos.',
        PROVIDER_PERMANENT: 'La red no pudo sincronizar esta cuenta o no está configurada.',
        CONFLICT: 'Hay una operación en conflicto con esta cuenta. Inténtalo de nuevo.',
        INTERNAL: 'No pudimos sincronizar la cuenta. Inténtalo de nuevo más tarde.',
      },
      connectErrors: {
        oauth_state: 'La autorización caducó o no fue válida. Inténtalo de nuevo.',
        not_configured: 'Esta red aún no está configurada en este entorno.',
        oauth_denied: 'Cancelaste la conexión en la red social.',
        oauth_failed: 'No se pudo completar la conexión con la red. Inténtalo de nuevo.',
        account_mismatch: 'Autorizaste una cuenta distinta a la que querías reconectar.',
        not_found: 'No encontramos la cuenta que querías reconectar.',
      },
    },
    relativeTime: {
      justNow: 'hace un momento',
    },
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
      placeholder: 'Las publicaciones sincronizadas aparecerán aquí.',
    },
    settings: {
      title: 'Ajustes',
      placeholder: 'El perfil, la zona horaria y el tema se configurarán aquí.',
    },
  },
} as const;
