import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../components/ui/Icon';
import ContentBrowser from '../components/marketplace/ContentBrowser';
import CollectionsView from '../components/marketplace/CollectionsView';
import styles from './MarketplacePage.module.css';

// 模组市场页：从原"下载中心"拆分而来，专注在线内容浏览与安装。
// 游戏版本下载与整合包导入留在 /versions；已安装内容管理在 /library。
type MarketTab = 'mod' | 'resourcepack' | 'shader' | 'world' | 'collections';

export default function MarketplacePage() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const modQuery = searchParams.get('q') ?? '';

  const sidebarItems: { id: MarketTab; label: string; icon: string }[] = [
    { id: 'mod', label: t('versions.tabMod'), icon: 'puzzle' },
    { id: 'resourcepack', label: t('versions.tabResourcePack'), icon: 'palette' },
    { id: 'shader', label: t('versions.tabShader'), icon: 'sun' },
    { id: 'world', label: t('versions.tabWorld'), icon: 'globe' },
    { id: 'collections', label: t('sidebar.collections'), icon: 'heart' },
  ];

  const activeTab = sidebarItems.find(({ id }) => id === searchParams.get('tab'))?.id ?? 'mod';
  return (
    <div className={styles.marketplace}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarCategory}>
          <div className={styles.sidebarCategoryTitle}>{t('versions.catContent')}</div>
          {sidebarItems.map((item) => (
            <button
              key={item.id}
              className={`${styles.sidebarItem} ${activeTab === item.id ? styles.sidebarItemActive : ''}`}
              onClick={() => activeTab !== item.id && setSearchParams({ tab: item.id })}
            >
              <Icon name={item.icon as never} size={14} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </aside>

      <div className={styles.content}>
        {activeTab === 'mod' && <ContentBrowser key={modQuery} contentType="mod" initialQuery={modQuery} />}
        {activeTab === 'resourcepack' && <ContentBrowser contentType="resourcepack" />}
        {activeTab === 'shader' && <ContentBrowser contentType="shader" />}
        {activeTab === 'world' && <ContentBrowser contentType="datapack" />}

        {activeTab === 'collections' && <CollectionsView showHeader />}
      </div>
    </div>
  );
}
