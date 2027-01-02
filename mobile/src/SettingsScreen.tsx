import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { RELEASES_URL, SOURCE_URL } from "@/lib/about";
import { LANG_NAME, LANGS, LOCALE } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { THEME_CHOICES } from "@/lib/theme";
import { setLang, useLang, useT } from "@/lib/useLang";
import { useNewVersion } from "@/lib/useNewVersion";
import { useThemeChoice } from "@/lib/useTheme";
import { versionLabel } from "@/lib/version";
import { lastBackup, type LastBackup } from "./backup";
import { BackupDialog } from "./BackupDialog";
import { chooseTheme } from "./theme";
import { useDrive, useDriveAttention } from "./drive";
import { useInstalledVersion } from "./useInstalledVersion";

interface Props {
  onBack: () => void;
  /** Choose a backup (or trip) file. */
  onRestore: () => void;
  onDrive: () => void;
}

/** The app's own settings: language, look, backup, Google Drive and which version this is. */
export function SettingsScreen({ onBack, onRestore, onDrive }: Props) {
  const t = useT();
  const lang = useLang();
  const theme = useThemeChoice();
  const email = useDrive((s) => s.email);
  const attention = useDriveAttention();
  const hasTrips = useStore((s) => Object.keys(s.trips).length > 0);
  const version = useInstalledVersion();
  const newer = useNewVersion(version);
  const [last, setLast] = useState<LastBackup>();
  const [backupOpen, setBackupOpen] = useState(false);
  useEffect(() => {
    if (!backupOpen) lastBackup().then(setLast, () => undefined);
  }, [backupOpen]);

  return (
    <div className="screen">
      <header className="appbar">
        <button className="icon-btn" onClick={onBack} aria-label={t("common.back")}>
          <Icon name="back" size={22} />
        </button>
        <h1 className="grow">{t("common.settings")}</h1>
      </header>
      <main className="content settings">
        <Choice title={t("settings.language")} options={LANGS.map((l) => ({ value: l, label: LANG_NAME[l], lang: l }))} value={lang} onChoose={setLang} />
        <Choice
          title={t("settings.appearance")}
          options={THEME_CHOICES.map((c) => ({ value: c, label: t(`theme.${c}`) }))}
          value={theme}
          onChoose={chooseTheme}
        />
        <section className="set-group">
          <h2>{t("home.yourTrips")}</h2>
          <div className="set-box">
            <Row
              icon="export"
              label={t("backup.menu")}
              hint={
                !hasTrips
                  ? t("backup.noTrips")
                  : last
                    ? t("backup.last", {
                        date: new Date(last.at).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long" }),
                        trips: t("backup.trips", { n: last.trips }),
                      })
                    : t("backup.never")
              }
              disabled={!hasTrips}
              onClick={() => setBackupOpen(true)}
            />
            <Row icon="import" label={t("restore.title")} hint={t("restore.menuHint")} onClick={onRestore} />
            <Row
              icon={attention ? "warn" : "cloud"}
              label={t("drive.name")}
              hint={attention ? t("sync.notSynced") : (email ?? t("drive.notConnected"))}
              attention={attention}
              onClick={onDrive}
            />
          </div>
        </section>
        <section className="set-group">
          <h2>{t("settings.aboutTitle")}</h2>
          <div className="set-box">
            <Row
              icon="phone"
              label={`TripDeck ${versionLabel(version) ?? ""}`}
              hint={t(newer ? "phoneSettings.update" : "phoneSettings.releases")}
              href={RELEASES_URL}
              chip={newer}
            />
            <Row icon="info" label={t("phoneSettings.help")} hint={t("phoneSettings.license")} href={SOURCE_URL} />
          </div>
        </section>
      </main>
      {backupOpen && <BackupDialog onDone={() => setBackupOpen(false)} onClose={() => setBackupOpen(false)} />}
    </div>
  );
}

function Choice<T extends string>({
  title,
  options,
  value,
  onChoose,
}: {
  title: string;
  options: { value: T; label: string; lang?: string }[];
  value: T;
  onChoose: (value: T) => void;
}) {
  return (
    <section className="set-group">
      <h2>{title}</h2>
      <div className="set-box set-choice" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button
            key={o.value}
            role="radio"
            lang={o.lang}
            aria-checked={value === o.value}
            className={`btn${value === o.value ? " primary" : ""}`}
            onClick={() => onChoose(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/** A line that opens something: a dialog, or a page in the browser. */
export function Row({
  icon,
  label,
  hint,
  chip,
  href,
  attention,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  hint: string;
  chip?: string;
  href?: string;
  attention?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const inside = (
    <>
      <Icon name={icon} size={20} />
      <span className="set-text">
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      {chip ? (
        <span className="set-chip merge">{chip}</span>
      ) : (
        <span className="set-more">
          <Icon name="chevron" size={18} />
        </span>
      )}
    </>
  );
  const className = `set-row${attention ? " attention" : ""}`;
  return href ? (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {inside}
    </a>
  ) : (
    <button className={className} disabled={disabled} onClick={onClick}>
      {inside}
    </button>
  );
}
