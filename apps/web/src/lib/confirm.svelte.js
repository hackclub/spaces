class ConfirmState {
  request = $state.raw(null);

  ask({
    title,
    subtitle = '',
    message = '',
    items = [],
    warning = '',
    confirmLabel = 'Confirm',
    busyLabel = '',
    icon = 'warning',
    action = null,
    focusConfirm = false,
  }) {
    return new Promise((resolve) => {
      this.request?.resolve(false);
      this.request = {
        title,
        subtitle,
        message,
        items,
        warning,
        confirmLabel,
        busyLabel,
        icon,
        action,
        focusConfirm,
        resolve,
      };
    });
  }

  settle(request, result) {
    if (this.request === request) this.request = null;
    request?.resolve(result);
  }
}

export const confirmState = new ConfirmState();

export const confirmAction = (options) => confirmState.ask(options);
