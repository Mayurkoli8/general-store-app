type Btn = { text?: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };

/** Browser replacement for React Native's Alert.alert: window.alert / window.confirm. */
export const Alert = {
  alert(title: string, message?: string, buttons?: Btn[]) {
    const text = [title, message].filter(Boolean).join('\n\n');
    const actions = (buttons ?? []).filter((b) => b.style !== 'cancel');
    if (!buttons || buttons.length <= 1) {
      window.alert(text);
      buttons?.[0]?.onPress?.();
      return;
    }
    // Several choices: confirm the main action; with more than one action, offer them one by one.
    for (const b of actions) {
      if (window.confirm(actions.length > 1 ? `${text}\n\n→ ${b.text}?` : text)) {
        b.onPress?.();
        return;
      }
    }
    buttons.find((b) => b.style === 'cancel')?.onPress?.();
  },
};
