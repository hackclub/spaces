const DISMISSED_KEY = 'spaces-access-popup-dismissed';

const readDismissed = () => {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
};

class AccessPopupState {
  open = $state(false);
  dismissed = $state(readDismissed());

  show() {
    this.open = true;
  }

  dismiss() {
    this.open = false;
    this.dismissed = true;
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      return;
    }
  }
}

export const accessPopup = new AccessPopupState();

export const isAccessError = (err) => err?.data?.code === 'access_required';
