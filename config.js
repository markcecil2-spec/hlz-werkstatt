// Öffentliche Verbindungsdaten zu Supabase. Der Schlüssel ist der "publishable"/"anon" Key –
// er darf öffentlich sein, weil alle Daten nur über Funktionen mit Geheimlink erreichbar sind.
// Leer lassen = Testmodus im Browser (Links: #m=mark-test bzw. #t=thomas-test).
window.WERKSTATT_CONFIG = {
  SUPABASE_URL: "https://vmdkjitibydgpxnjjdmp.supabase.co",
  SUPABASE_KEY: "sb_publishable_5HzHnf5OFibI4yZ0xUmT5A_vv5tXAtS",
  // Google-Skript in Marks Konto, das Thomas per E-Mail informiert (prüft Marks Zugang, Empfänger steht nur dort)
  MAIL_URL: "https://script.google.com/macros/s/AKfycbx-46nA89iBDkFV24lFOrr7XNvv_88JlG8i5QD-UCK0qAOUu1d56DmaPfKh3oHUjdlMXw/exec"
};
