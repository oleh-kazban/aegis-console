// English strings for the operators area.
export const operatorsEnUS = {
  view: {
    title: 'Console Operators',
    subtitle: 'Accounts that can sign in to this console.',
  },
  create: 'Create admin',
  columns: {
    username: 'Username',
    role: 'Role',
    status: 'Status',
    created: 'Created',
    lastSignIn: 'Last sign-in',
    actions: 'Actions',
  },
  never: 'Never',
  status: {
    active: 'Active',
    disabled: 'Disabled',
    temporary: 'Temporary password',
  },
  actionsFor: 'Actions for {{username}}',
  menu: {
    sessions: 'Sessions',
    disable: 'Disable',
    enable: 'Enable',
    resetPassword: 'Reset password',
    revokeSessions: 'Revoke all sessions',
    delete: 'Delete',
  },
  empty: 'No administrators yet. Create one to give someone their own sign-in.',
  loadFailed: 'Could not load operators',
  retry: 'Retry',
  actionFailed: 'Action failed',
  createModal: {
    title: 'Create admin',
    description: 'Aegis generates a temporary password. It is shown once.',
    usernameLabel: 'Username',
    submit: 'Create',
    failed: 'Could not create the account',
  },
  password: {
    title: 'Temporary password for {{username}}',
    warning:
      'Copy it now and give it to the user. You cannot see it again after you close this dialog.',
    label: 'Temporary password',
    copyFailed: 'Could not copy. Select the password and copy it by hand.',
    done: 'Done',
  },
  sessions: {
    title: 'Sessions of {{username}}',
    loadFailed: 'Could not load sessions',
  },
  confirm: {
    disable: {
      title: 'Disable {{username}}?',
      description: 'They are signed out now and cannot sign in until you enable the account.',
      confirm: 'Disable',
    },
    reset: {
      title: 'Reset the password of {{username}}?',
      description:
        'The current password stops working and they are signed out. They get a temporary password and must set a new one.',
      staysDisabled: 'The account stays disabled.',
      confirm: 'Reset password',
    },
    revoke: {
      title: 'Revoke all sessions of {{username}}?',
      description: 'They are signed out on every device. Their password does not change.',
      confirm: 'Revoke all sessions',
    },
    delete: {
      title: 'Delete {{username}}?',
      description: 'They are signed out and the account is removed. This cannot be undone.',
      confirm: 'Delete',
    },
  },
};
