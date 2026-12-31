export type ScreenId = 'library' | 'project' | 'models' | 'studio' | 'editor' | 'settings' | 'covers' | 'audio';
export type ThemeMode = 'light' | 'dark' | 'system';

interface SidebarProps {
  active: ScreenId;
  onNavigate: (id: ScreenId) => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onAbout: () => void;
  /** Отладка №7: метки версий — из фактических данных, а не захардкоженные. */
  appVersion?: string | null;
  schemaVersion?: number | null;
}

// Боковая панель по ТЗ 7.2. «Арт-студия» — WP12 (фаза 2); «Аудио» — WP18
// (план фаза 3): экран озвучки и аудиокниг.
// Фаза 1 «ядро в поток» (решение №34 от 28.12.2026, изменяет решение №16):
// переключатель «Режим» (Текст/Обложки/Аудио) удалён — единая ось навигации;
// «Обложки» и «Аудио» — обычные пункты меню.
const ITEMS: { id: ScreenId; label: string }[] = [
  { id: 'library', label: 'Библиотека' },
  { id: 'project', label: 'Проект' },
  { id: 'models', label: 'Модели' },
  { id: 'studio', label: 'Арт-студия' },
  { id: 'covers', label: 'Обложки' },
  { id: 'editor', label: 'Редактор' },
  { id: 'audio', label: 'Аудио' },
  { id: 'settings', label: 'Настройки' }
];

const THEME_LABELS: Record<ThemeMode, string> = {
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Сист.'
};

export default function Sidebar({
  active,
  onNavigate,
  themeMode,
  onThemeChange,
  onAbout,
  appVersion,
  schemaVersion
}: SidebarProps) {
  // Отладка №7: версия приложения — из package.json (app:info), схема БД — из db:status.
  // Захардкоженные «фаза 3 · v0.1.0» и «схема БД v6» заменены фактическими данными.
  const versionLabel = appVersion ? `v${appVersion}` : '';
  const schemaNote = schemaVersion != null ? `ТЗ v2.0 · схема БД v${schemaVersion}` : 'ТЗ v2.0';
  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        Второе перо
        {versionLabel ? <small>{versionLabel}</small> : null}
      </div>

      <nav className="sidebar__nav">
        {ITEMS.map((it) => (
          <button
            key={it.id}
            type="button"
            className={`nav-item${active === it.id ? ' nav-item--active' : ''}`}
            onClick={() => onNavigate(it.id)}
          >
            {it.label}
          </button>
        ))}
      </nav>

      <div className="sidebar__footer">
        {/* ТЗ 7.2: профиль (локальный) — в том числе «О приложении» (S0.5). */}
        <button type="button" className="nav-item sidebar__about" onClick={onAbout}>
          О программе
        </button>
        <div className="theme-switch" role="group" aria-label="Тема интерфейса">
          {(Object.keys(THEME_LABELS) as ThemeMode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={themeMode === m ? 'active' : ''}
              onClick={() => onThemeChange(m)}
            >
              {THEME_LABELS[m]}
            </button>
          ))}
        </div>
        <div className="sidebar__note">{schemaNote}</div>
      </div>
    </aside>
  );
}