export const defaults = { intro: true, sound: true };

export function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem('intra-preferences') ?? '{}');
    return { intro: saved.intro !== false, sound: saved.sound !== false };
  } catch {
    return { ...defaults };
  }
}

export function savePreferences(value: typeof defaults) {
  try {
    localStorage.setItem('intra-preferences', JSON.stringify(value));
  } catch {
    // Preferences can still be changed for the current page.
  }
}
