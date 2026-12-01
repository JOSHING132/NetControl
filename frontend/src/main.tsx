import React from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import './style.css';

type Profile = { name: string; latency_ms: number; jitter_ms: number; loss_percent: number; max_bytes_per_second: number };
type ProcessInfo = { pid: number; name: string; executable_path?: string | null; has_active_tcp_connection: boolean };
type ProcessSnapshot = { processes: ProcessInfo[]; tcp_inspection_available: boolean; tcp_inspection_note?: string | null };
type DisplayProcess = ProcessInfo & { process_count?: number; application_kind?: 'app' | 'exe' | 'proc' };
type Snapshot = { settings: { listen: string; active_profile: string; profiles: Profile[] }; running: boolean; platform: { platform: string; mode: string; detail: string } };
type Page = 'home' | 'apps' | 'profiles' | 'debug' | 'about';
type ProcessFilter = 'all' | 'apps' | 'connections';
type Language = 'ru' | 'en';
type Theme = 'light' | 'dark';

function NavIcon({ name }: { name: Page }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const paths: Record<Page, React.ReactNode> = {
    home: <><path d="M3.5 10 12 3.5 20.5 10v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z"/><path d="M9 20.5v-6h6v6M7.5 10h9"/></>,
    apps: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><path d="M15 14h4M15 17h4M15 20h4"/></>,
    profiles: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2M5 5l2 2"/></>,
    debug: <><path d="M9 8 5.5 12 9 16M15 8l3.5 4-3.5 4M13.5 5 10.5 19"/><circle cx="12" cy="12" r="9.5"/></>,
    about: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
  };
  return <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true" {...common}>{paths[name]}</svg>;
}

function ProcessIcon({ process }: { process: DisplayProcess }) {
  const path = (process.executable_path ?? '').toLowerCase();
  const isExe = process.application_kind === 'exe' || process.name.toLowerCase().endsWith('.exe') || path.endsWith('.exe');
  const isApp = process.application_kind === 'app' || path.includes('.app/');
  const kind = isExe ? 'exe' : isApp ? 'app' : 'proc';
  return <span className={`process-avatar ${kind}`} aria-hidden="true">{isExe ? 'EXE' : isApp ? 'APP' : <svg viewBox="0 0 24 24"><path d="M5 5h14v14H5zM8 9h8M8 12h5M8 15h8"/></svg>}</span>;
}

function isApplicationProcess(process: ProcessInfo) {
  const path = (process.executable_path ?? '').toLowerCase();
  const name = process.name.toLowerCase();
  return /\.app(?:\/|$)/i.test(path) || name.endsWith('.exe') || path.startsWith('/opt/') || path.startsWith('/app/') || path.includes('/.local/');
}

const systemProcess = (process: ProcessInfo) => {
  const name = process.name.toLowerCase();
  const path = (process.executable_path ?? '').toLowerCase();
  return path.startsWith('/system/') || path.startsWith('/library/apple/') || path.startsWith('/usr/libexec/') || path.startsWith('/sbin/') || path.startsWith('/usr/sbin/') || path.startsWith('/usr/bin/') ||
    /^(kernel_task|launchd|logd|windowserver|mds|mdworker|trustd|opendirectoryd|endpointsecurityd|autofsd|aslmanager|automountd|cloudphotod|diskarbitrationd|fseventsd|notifyd|powerd|runningboardd|securityd|syspolicyd|systemstats|systemextensionsd|systemd|kworker.*|dbus-daemon|svchost\.exe|csrss\.exe|services\.exe|lsass\.exe|smss\.exe|wininit\.exe|winlogon\.exe)$/.test(name);
};

function App() {
  const [language, setLanguage] = React.useState<Language>(() => localStorage.getItem('netcontrol-language') === 'en' ? 'en' : 'ru');
  const [theme, setTheme] = React.useState<Theme>(() => localStorage.getItem('netcontrol-theme') === 'dark' ? 'dark' : 'light');
  const [snapshot, setSnapshot] = React.useState<Snapshot | null>(null);
  const [draft, setDraft] = React.useState<Profile | null>(null);
  const [quality, setQuality] = React.useState(100);
  const [processes, setProcesses] = React.useState<ProcessInfo[]>([]);
  const [tcpInspectionAvailable, setTcpInspectionAvailable] = React.useState(true);
  const [tcpInspectionNote, setTcpInspectionNote] = React.useState('');
  const [processFilter, setProcessFilter] = React.useState<ProcessFilter>('all');
  const [query, setQuery] = React.useState('');
  const [showSystem, setShowSystem] = React.useState(false);
  const [page, setPage] = React.useState<Page>('home');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const loadSnapshot = React.useCallback(async () => {
    const next = await invoke<Snapshot>('get_app_snapshot'); setSnapshot(next);
    const selected = next.settings.profiles.find(p => p.name === next.settings.active_profile) ?? next.settings.profiles[0];
    if (selected) { setDraft({ ...selected }); setQuality(Math.max(0, Math.min(100, 100 - Math.round(selected.latency_ms / 5)))); }
  }, []);
  React.useEffect(() => { loadSnapshot().catch(reason => setError(`${language === 'ru' ? 'Не удалось загрузить NetControl' : 'Could not load NetControl'}: ${String(reason)}`)); }, [loadSnapshot, language]);

  async function runAction<T>(action: () => Promise<T>, success?: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await action(); if (success) setNotice(success);
      if (result && typeof result === 'object' && 'settings' in result) {
        const next = result as unknown as Snapshot; setSnapshot(next);
        const selected = next.settings.profiles.find(p => p.name === next.settings.active_profile) ?? next.settings.profiles[0];
        if (selected) { setDraft({ ...selected }); setQuality(Math.max(0, Math.min(100, 100 - Math.round(selected.latency_ms / 5)))); }
      } else await loadSnapshot();
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  }
  async function loadProcesses() {
    setError('');
    try {
      const result = await invoke<ProcessSnapshot>('list_processes');
      setProcesses(result.processes);
      setTcpInspectionAvailable(result.tcp_inspection_available);
      setTcpInspectionNote(result.tcp_inspection_note ?? '');
    } catch (reason) { setError(String(reason)); }
  }
  function updateQuality(value: number) {
    setQuality(value); setDraft(p => p ? { ...p, latency_ms: (100 - value) * 5, jitter_ms: Math.round((100 - value) / 2) } : p);
  }
  function setNumber(key: keyof Profile, raw: string) {
    if (!draft || key === 'name') return;
    const max = key === 'loss_percent' ? 100 : 60000;
    const value = Math.min(max, Math.max(0, Number(raw) || 0)); setDraft({ ...draft, [key]: value });
    if (key === 'latency_ms') setQuality(Math.max(0, Math.min(100, 100 - Math.round(value / 5))));
  }
  const matchingProcesses = processes.filter(p => (showSystem || !systemProcess(p)) && `${p.name} ${p.pid} ${p.executable_path ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  const connectedProcesses = matchingProcesses.filter(p => p.has_active_tcp_connection);
  const applicationMap = new Map<string, { name: string; path: string; items: ProcessInfo[] }>();
  for (const process of matchingProcesses) {
    if (!isApplicationProcess(process)) continue;
    const path = process.executable_path ?? '';
    const bundle = path.match(/^(.*?\.app)(?:\/|$)/i)?.[1];
    const key = bundle?.toLowerCase() ?? (path || process.name).toLowerCase();
    const name = bundle ? bundle.split('/').pop()!.replace(/\.app$/i, '') : process.name.replace(/\.exe$/i, '');
    const group = applicationMap.get(key) ?? { name, path: bundle ?? path, items: [] };
    group.items.push(process);
    applicationMap.set(key, group);
  }
  const applicationRows: DisplayProcess[] = [...applicationMap.values()].map(group => ({
    pid: group.items[0].pid,
    name: group.name,
    executable_path: group.path || group.items[0].executable_path,
    has_active_tcp_connection: group.items.some(process => process.has_active_tcp_connection),
    process_count: group.items.length,
    application_kind: group.path.toLowerCase().includes('.app') ? 'app' : group.items[0].name.toLowerCase().endsWith('.exe') ? 'exe' : 'proc',
  }));
  const filtered: DisplayProcess[] = processFilter === 'apps' ? applicationRows : processFilter === 'connections' ? connectedProcesses : matchingProcesses;
  const profile = draft;
  const t = (ru: string, en: string) => language === 'ru' ? ru : en;
  const nav: [Page, string, string][] = [['home', '', t('Обзор', 'Overview')], ['apps', '', t('Приложения', 'Applications')], ['profiles', '', t('Профили', 'Profiles')], ['debug', '', t('Отладка', 'Debug')], ['about', '', t('О проекте', 'About')]];
  const label = quality === 100 ? t('Без добавленной задержки', 'No added latency') : quality >= 65 ? t('Небольшая задержка', 'Slight delay') : quality >= 30 ? t('Нестабильное соединение', 'Unstable connection') : t('Сильная задержка', 'Heavy delay');
  const platformDetail = snapshot ? language === 'ru' ? snapshot.platform.detail : snapshot.platform.platform === 'macOS' ? 'Transparent per-app control requires a signed Network Extension and Apple entitlements; they are not included.' : snapshot.platform.platform === 'Windows' ? 'Transparent per-app control requires a Windows Filtering Platform driver and system service; they are not included.' : snapshot.platform.platform === 'Linux' ? 'Transparent per-app control requires privileged cgroups and nftables/eBPF integration; it is not included.' : 'This operating system is not supported.' : t('Загружается информация о системе.', 'Loading system details.');
  React.useEffect(() => { localStorage.setItem('netcontrol-language', language); document.documentElement.lang = language; }, [language]);
  React.useEffect(() => { localStorage.setItem('netcontrol-theme', theme); document.documentElement.dataset.theme = theme; }, [theme]);

  return <div className="shell" data-theme={theme}>
    <aside className="sidebar"><div className="brand"><span className="brand-mark"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 35V13l28 22V13"/><circle cx="10" cy="13" r="3"/><circle cx="38" cy="35" r="3"/></svg></span><div><b>NetControl</b><small>NETWORK LAB</small></div></div>
      <div className="nav-caption">{t('РАБОЧЕЕ ПРОСТРАНСТВО', 'WORKSPACE')}</div><nav>{nav.map(([id, , title]) => <button key={id} className={`nav-item ${page === id ? 'selected' : ''}`} onClick={() => setPage(id)}><NavIcon name={id}/>{title}{id === 'debug' && <em>DEV</em>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="side-state"><i className={snapshot?.running ? 'active' : ''}/><span>{snapshot?.running ? t('Прокси работает', 'Proxy running') : t('Прокси остановлен', 'Proxy stopped')}</span></div><small>{t('Версия 0.1.0 · MVP', 'Version 0.1.0 · MVP')}</small></div>
    </aside>
    <main className="main"><header className="topbar"><div><span className="crumb">NETCONTROL</span><span className="slash">/</span>{nav.find(item => item[0] === page)?.[2]}</div><div className="top-meta"><button className="mode-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? t('Включить тёмную тему', 'Switch to dark theme') : t('Включить светлую тему', 'Switch to light theme')}>{theme === 'light' ? '☾' : '☀'}<span>{theme === 'light' ? t('СВЕТЛАЯ', 'LIGHT') : t('ТЁМНАЯ', 'DARK')}</span></button><button className="language-toggle" onClick={() => setLanguage(language === 'ru' ? 'en' : 'ru')} aria-label={t('Switch language to English', 'Переключить язык на русский')}>{language === 'ru' ? 'EN' : 'RU'}</button><span className="platform">{snapshot?.platform.platform ?? t('Подключение…', 'Connecting…')}</span><span className={`status-pill ${snapshot?.running ? 'running' : ''}`}><i/>{snapshot?.running ? t('АКТИВЕН', 'ACTIVE') : t('ГОТОВ', 'READY')}</span></div></header>
      {error && <div className="message error">{error}</div>}{notice && <div className="message notice">{notice}</div>}

      {page === 'home' && <><section className="welcome"><div><p className="eyebrow">{t('УПРАВЛЕНИЕ СОЕДИНЕНИЕМ', 'CONNECTION CONTROL')}</p><h1>{t('Смоделируйте качество сети', 'Shape your network conditions')}</h1><p>{t('Профиль добавляет задержку и ограничивает скорость для подключений через локальный SOCKS5.', 'The profile adds latency and limits speed for connections routed through local SOCKS5.')}</p></div><button className={`button ${snapshot?.running ? 'danger' : 'primary'}`} disabled={busy || !snapshot} onClick={() => snapshot && runAction(() => snapshot.running ? invoke<Snapshot>('stop_proxy') : invoke<Snapshot>('start_proxy', { profileName: snapshot.settings.active_profile }), snapshot.running ? t('Локальный прокси остановлен', 'Local proxy stopped') : t('Локальный прокси запущен', 'Local proxy started'))}>{snapshot?.running ? t('Остановить прокси', 'Stop proxy') : t('Запустить прокси', 'Start proxy')} <span>→</span></button></section>
        <section className="notice-card"><span className="notice-icon">i</span><div><b>{t('Приложения подключаются только по вашему выбору', 'Apps connect only when you configure them')}</b><p>{t('NetControl не перехватывает системный трафик и не применяет настройки к выбранным процессам. Укажите SOCKS5', 'NetControl does not intercept system traffic or apply settings to selected processes. Set SOCKS5')} <code>127.0.0.1:1080</code> {t('в настройках самого приложения.', 'in the app settings.')}</p></div><button className="text-button" onClick={() => setPage('apps')}>{t('Список процессов', 'Process list')} →</button></section>
        <section className="panel quality-panel"><div className="panel-head"><div><p className="eyebrow">{t('БЫСТРАЯ НАСТРОЙКА', 'QUICK CONTROL')}</p><h2>{t('Качество соединения', 'Connection quality')} <span className="quality-value">{quality}%</span></h2></div><span className="quality-description">{label}</span></div><input className="range" type="range" min="0" max="100" value={quality} disabled={snapshot?.running} onChange={e => updateQuality(Number(e.target.value))}/><div className="range-labels"><span>{t('Сильная задержка', 'Heavy delay')}</span><span>{t('Без изменений', 'No added delay')}</span></div><div className="slider-footer"><span>{t('Меняет задержку и джиттер в черновике профиля', 'Adjusts latency and jitter in the profile draft')}</span><button className="button small primary" disabled={busy || snapshot?.running || !profile} onClick={() => profile && runAction(() => invoke<Snapshot>('save_profile', { profile }), t('Настройки профиля сохранены', 'Profile settings saved'))}>{t('Сохранить изменения', 'Save changes')}</button></div></section>
        <div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><p className="eyebrow">{t('ТЕКУЩИЙ ПРОФИЛЬ', 'ACTIVE PROFILE')}</p><h2>{t('Параметры сети', 'Network settings')}</h2></div><button className="text-button" onClick={() => setPage('debug')}>{t('Все параметры', 'All settings')} →</button></div><div className="stat-grid"><div className="stat"><span>{t('Задержка', 'Latency')}</span><b>{profile?.latency_ms ?? '—'} <small>{t('мс', 'ms')}</small></b></div><div className="stat"><span>{t('Джиттер', 'Jitter')}</span><b>{profile?.jitter_ms ?? '—'} <small>{t('мс', 'ms')}</small></b></div><div className="stat"><span>{t('Ограничение скорости', 'Bandwidth limit')}</span><b>{profile?.max_bytes_per_second ? `${Math.round(profile.max_bytes_per_second / 1024)} KB/s` : t('Нет', 'None')}</b></div></div><div className="profile-select"><span>{t('Профиль', 'Profile')}</span><select disabled={!snapshot || snapshot.running || busy} value={snapshot?.settings.active_profile ?? ''} onChange={e => runAction(() => invoke<Snapshot>('select_profile', { profileName: e.target.value }))}>{snapshot?.settings.profiles.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}</select></div></section><section className="panel platform-panel"><p className="eyebrow">{t('ПЛАТФОРМА', 'PLATFORM')}</p><h2>{snapshot?.platform.platform ?? t('Определяется', 'Detecting')}</h2><p>{platformDetail}</p><div className="platform-line"><span>{t('Локальный адрес', 'Local address')}</span><code>{snapshot?.settings.listen ?? '127.0.0.1:1080'}</code></div><div className="platform-line"><span>{t('Тип трафика', 'Traffic type')}</span><b>TCP CONNECT</b></div></section></div>
      </>}

      {page === 'apps' && <><section className="page-title"><p className="eyebrow">{t('ОБНАРУЖЕНИЕ ПРОЦЕССОВ', 'PROCESS DISCOVERY')}</p><h1>{t('Приложения', 'Applications')}</h1><p>{t('Переключайте список процессов, приложений и процессов с установленным TCP-соединением.', 'Switch between process, app, and established TCP connection views.')}</p></section><section className="connection-modes" aria-label={t('Способы подключения', 'Connection methods')}><article className="connection-mode selected"><div className="mode-icon" aria-hidden="true">⇄</div><div className="mode-copy"><div className="mode-title"><h2>SOCKS5</h2><span className="mode-badge available">{t('Доступен', 'Available')}</span></div><p>{t('Приложение должно поддерживать SOCKS5 и быть настроено на 127.0.0.1:1080. Подходит не для всех программ.', 'The app must support SOCKS5 and be configured for 127.0.0.1:1080. Some apps do not support proxies.')}</p></div><span className="mode-radio" aria-label={t('Выбранный способ', 'Selected method')}/></article><article className="connection-mode unavailable"><div className="mode-icon" aria-hidden="true">⌁</div><div className="mode-copy"><div className="mode-title"><h2>{t('Системный перехват', 'System interception')}</h2><span className="mode-badge pending">{t('Пока недоступен', 'Not available yet')}</span></div><p>{t('Позволит управлять трафиком без настройки прокси в каждом приложении. Требует отдельного системного компонента для macOS, Windows или Linux; в этой версии его нет.', 'Would route app traffic without per-app proxy setup. It requires a native component for macOS, Windows, or Linux; none is included in this version.')}</p></div><span className="mode-lock" aria-hidden="true">⌑</span></article></section><section className="panel process-panel"><div className="panel-head"><div><h2>{processFilter === 'apps' ? t('Приложения', 'Applications') : processFilter === 'connections' ? t('Сетевые соединения', 'Network connections') : t('Процессы', 'Processes')}</h2><p className="panel-sub">{t(`${filtered.length} показано`, `${filtered.length} shown`)}</p></div><button className="button secondary" disabled={busy} onClick={loadProcesses}>↻ {t('Обновить список', 'Refresh list')}</button></div><div className="segmented" role="tablist" aria-label={t('Фильтр списка', 'List filter')}><button role="tab" aria-selected={processFilter === 'all'} className={processFilter === 'all' ? 'active' : ''} onClick={() => setProcessFilter('all')}>{t('Все процессы', 'All processes')} <span>{matchingProcesses.length}</span></button><button role="tab" aria-selected={processFilter === 'apps'} className={processFilter === 'apps' ? 'active' : ''} onClick={() => setProcessFilter('apps')}>{t('Приложения', 'Applications')} <span>{applicationRows.length}</span></button><button role="tab" aria-selected={processFilter === 'connections'} className={processFilter === 'connections' ? 'active' : ''} onClick={() => setProcessFilter('connections')}>{t('Есть соединение', 'Connected')} <span>{tcpInspectionAvailable ? connectedProcesses.length : '—'}</span></button></div><div className="filter-row"><label className="search"><span>⌕</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Найти по имени, пути или PID', 'Search by name, path or PID')}/></label><label className="toggle-label"><input type="checkbox" checked={showSystem} onChange={e => setShowSystem(e.target.checked)}/><span>{t('Показывать системные процессы', 'Show system processes')}</span></label></div>{processFilter === 'connections' && <div className={`connection-note ${tcpInspectionAvailable ? '' : 'unavailable'}`}>{tcpInspectionAvailable ? t('Показаны процессы с установленными TCP-соединениями. Это не измерение текущего расхода данных; UDP-соединения не учитываются. Часть системных процессов может быть скрыта правами ОС.', 'Shows processes with established TCP connections. This does not measure current data usage; UDP is not included. OS permissions may hide some processes.') : t(`Проверка соединений недоступна: ${tcpInspectionNote}`, `Connection inspection is unavailable: ${tcpInspectionNote}`)}</div>}<div className="process-table"><div className="table-head"><span>{processFilter === 'apps' ? t('ПРИЛОЖЕНИЕ', 'APPLICATION') : t('ПРОЦЕСС / ИСПОЛНЯЕМЫЙ ФАЙЛ', 'PROCESS / EXECUTABLE')}</span><span>{processFilter === 'apps' ? t('ПРОЦЕССЫ', 'PROCESSES') : 'PID'}</span></div>{filtered.length ? filtered.slice(0, 250).map(p => <div className="process-row" key={`${p.pid}-${p.name}`}><ProcessIcon process={p}/><div className="process-name"><b>{p.name}</b><small>{p.executable_path || t('Путь недоступен для текущего пользователя', 'Path unavailable to current user')}</small></div><code>{processFilter === 'apps' && p.process_count ? `${p.process_count} ${t('проц.', 'proc.')}` : p.pid}</code></div>) : <div className="empty">{processFilter === 'connections' && !tcpInspectionAvailable ? t('Невозможно проверить сетевые соединения на этой системе.', 'Cannot inspect network connections on this system.') : processes.length ? t('Нет процессов по заданному фильтру.', 'No processes match this filter.') : t('Нажмите «Обновить список», чтобы обнаружить запущенные процессы.', 'Press “Refresh list” to discover running processes.')}</div>}</div><p className="fine-print">{t('Фильтр системных процессов использует названия и пути как эвристику. Список соединений проверяет установленные TCP-соединения на момент обновления; это не правило управления трафиком.', 'The system-process filter uses name/path heuristics. Connections are a snapshot of established TCP sockets at refresh time, not a traffic control rule.')}</p></section></>}

      {page === 'profiles' && <><section className="page-title"><p className="eyebrow">{t('НАБОРЫ ПАРАМЕТРОВ', 'PRESETS')}</p><h1>{t('Профили сети', 'Network profiles')}</h1><p>{t('Сохраняйте разные сценарии и выбирайте активный профиль для локального прокси.', 'Save different scenarios and select a profile for the local proxy.')}</p></section><section className="panel"><div className="panel-head"><div><h2>{t('Сохранённые профили', 'Saved profiles')}</h2><p className="panel-sub">{t('Изменение профиля доступно при остановленном прокси.', 'Profiles can be changed while the proxy is stopped.')}</p></div><button className="button primary" disabled={busy || snapshot?.running} onClick={() => runAction(() => invoke<Snapshot>('create_profile'), t('Создан новый профиль', 'New profile created'))}>＋ {t('Новый профиль', 'New profile')}</button></div><div className="profile-list">{snapshot?.settings.profiles.map(p => <button key={p.name} className={`profile-card ${p.name === snapshot.settings.active_profile ? 'current' : ''}`} disabled={busy || snapshot.running} onClick={() => runAction(() => invoke<Snapshot>('select_profile', { profileName: p.name }))}><span className="profile-dot"/><span className="profile-card-name"><b>{p.name}</b><small>{t(`${p.latency_ms} мс задержки · ${p.jitter_ms} мс джиттера`, `${p.latency_ms} ms latency · ${p.jitter_ms} ms jitter`)}</small></span><span className="profile-selected">{p.name === snapshot.settings.active_profile ? t('АКТИВЕН', 'ACTIVE') : t('Выбрать →', 'Select →')}</span></button>)}</div></section></>}

      {page === 'debug' && <><section className="page-title"><p className="eyebrow">{t('РАСШИРЕННОЕ УПРАВЛЕНИЕ', 'ADVANCED CONTROLS')}</p><h1>{t('Отладка', 'Debug')}</h1><p>{t('Полный доступ к параметрам профиля и диагностике поведения прокси.', 'Full access to profile parameters and proxy diagnostics.')}</p></section><section className="debug-banner"><b>{t('Изменения действуют на SOCKS5-подключения, пока прокси работает.', 'Changes affect SOCKS5 connections while the proxy is running.')}</b><span>{t('Параметр потери удаляет фрагменты TCP-потока и может повредить передаваемые данные. Для обычного использования оставьте 0%.', 'Loss drops TCP stream chunks and may corrupt data. Keep it at 0% for normal use.')}</span></section><section className="debug-grid"><div className="panel"><div className="panel-head"><div><h2>{t('Расширенные параметры', 'Advanced settings')}</h2><p className="panel-sub">{t('Редактируется черновик выбранного профиля', 'Editing the selected profile draft')}</p></div><select disabled={!snapshot || snapshot.running || busy} value={snapshot?.settings.active_profile ?? ''} onChange={e => runAction(() => invoke<Snapshot>('select_profile', { profileName: e.target.value }))}>{snapshot?.settings.profiles.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}</select></div>{profile && <div className="fields">{([['latency_ms',t('Задержка','Latency'),t('мс','ms'),60000],['jitter_ms',t('Максимальный джиттер','Maximum jitter'),t('мс','ms'),60000],['loss_percent',t('Потеря фрагментов потока','Stream chunk loss'), '%',100],['max_bytes_per_second',t('Лимит скорости на направление','Per-direction bandwidth limit'),t('байт/с','bytes/s'),100000000]] as const).map(([key, title, unit, max]) => <label className="field" key={key}><span><b>{title}</b><small>{key === 'loss_percent' ? t('Вероятность отбрасывания TCP-фрагментов, не IP-пакетов','Chance of dropping TCP chunks, not IP packets') : key === 'max_bytes_per_second' ? t('0 — без ограничения','0 — unlimited') : t('0 — без добавления','0 — none added')}</small></span><div><input type="number" min="0" max={max} value={profile[key]} disabled={snapshot?.running} onChange={e => setNumber(key, e.target.value)}/><em>{unit}</em></div></label>)}<button className="button primary save-debug" disabled={busy || snapshot?.running} onClick={() => runAction(() => invoke<Snapshot>('save_profile', { profile }), t('Расширенные настройки сохранены', 'Advanced settings saved'))}>{t('Сохранить профиль', 'Save profile')}</button></div>}</div><section className="panel diagnostics"><p className="eyebrow">{t('ДИАГНОСТИКА', 'DIAGNOSTICS')}</p><h2>{t('Режим работы', 'Runtime')}</h2><div className="diagnostic"><span>{t('Слушатель SOCKS5', 'SOCKS5 listener')}</span><code>{snapshot?.settings.listen ?? '—'}</code></div><div className="diagnostic"><span>{t('Состояние', 'Status')}</span><b>{snapshot?.running ? t('Запущен', 'Running') : t('Остановлен', 'Stopped')}</b></div><div className="diagnostic"><span>{t('Протокол', 'Protocol')}</span><b>TCP CONNECT</b></div><p className="fine-print">{t('Запуск прокси не меняет системные настройки и не требует повышенных прав. Совместимое приложение должно быть настроено вручную.', 'Starting the proxy does not change system settings or require elevated privileges. Configure a compatible app manually.')}</p></section></section></>}

      {page === 'about' && <><section className="page-title"><p className="eyebrow">{t('ИНФОРМАЦИЯ', 'INFORMATION')}</p><h1>{t('О NetControl', 'About NetControl')}</h1><p>{t('Инструмент для проверки поведения приложений через локальный SOCKS5 прокси.', 'A tool for testing app behavior through a local SOCKS5 proxy.')}</p></section><div className="about-grid"><section className="panel author-card"><div className="author-avatar">AS</div><p className="eyebrow">{t('АВТОР', 'AUTHOR')}</p><h2>Александр Шаржуков</h2><p>{t('NetControl — экспериментальный проект с открытым исходным кодом.', 'NetControl is an experimental open-source project.')}</p><div className="contact-links"><a href="https://github.com/sharzhukov" target="_blank" rel="noreferrer">GitHub <span>↗</span></a><a href="https://t.me/sharzhukov" target="_blank" rel="noreferrer">Telegram <span>↗</span></a><a href="https://sharzhukov.com" target="_blank" rel="noreferrer">{t('Портфолио', 'Portfolio')} <span>↗</span></a><a href="https://clashcloud.dev" target="_blank" rel="noreferrer">{t('Рабочий сайт', 'Work')} <span>↗</span></a></div></section><section className="panel"><p className="eyebrow">{t('ТЕКУЩИЕ ВОЗМОЖНОСТИ', 'CURRENT CAPABILITIES')}</p><h2>{t('Поддержка платформ', 'Platform support')}</h2><p className="platform-copy">{t('Интерфейс и локальный прокси подготовлены для macOS, Windows и Linux. Список процессов использует системные средства каждой ОС; доступность полных путей зависит от прав и платформы.', 'The interface and local proxy target macOS, Windows, and Linux. Process discovery uses native OS facilities; full paths depend on permissions and platform.')}</p><div className="limitation"><b>{t('Per-app shaping пока недоступен', 'Per-app shaping is not available yet')}</b><p>{t('Для прозрачного управления трафиком нужны отдельные системные компоненты: Network Extension для macOS, WFP драйвер для Windows, интеграция cgroups/nftables/eBPF для Linux. Сейчас настройте SOCKS5 внутри целевого приложения.', 'Transparent app-level traffic control needs native components: Network Extension on macOS, a WFP driver on Windows, and cgroups/nftables/eBPF integration on Linux. For now, configure SOCKS5 in each target app.')}</p></div><a className="docs-link" href="https://github.com/sharzhukov" target="_blank" rel="noreferrer">{t('Профиль GitHub', 'GitHub profile')} <span>↗</span></a></section></div></>}
      <footer><span>NetControl · Apache-2.0</span><span>{t('Локальный режим · управление через Tauri IPC', 'Local mode · managed through Tauri IPC')}</span></footer>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
