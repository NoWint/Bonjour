import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatError } from '../../../../shared/utils/errorMapping';
import type { ModResult } from '../../../../shared/api';
import { useInstances } from '../../../../shared/stores/instanceStore';
import { useI18n } from '../../../../shared/i18n';
import { Button, Pagination, ContentCard, contentFromModResult } from '../ui';
import { Icon } from '../ui/Icon';
import type { ContentType, DataSource, ViewMode } from './types';
import { PAGE_SIZE } from './types';
import { searchContent, getBrowseContent } from './contentSource';
import styles from './ResultsView.module.css';

interface ResultsViewProps {
  contentType: ContentType;
  source: DataSource;
  searchQuery: string;
  selectedTags: string[];
  gameVersion: string;
  loader: string;
  sortBy: string;
  viewMode: ViewMode;
  page: number;
  onPage: (page: number) => void;
  onNavigate: (slug: string) => void;
}

function SkeletonGrid() {
  return (
    <div className={styles.skeletonGrid}>
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i} className={styles.skeletonCard}>
          <div className={styles.skeletonCard__img} />
          <div className={styles.skeletonCard__body}>
            <div className={styles.skeletonCard__line} style={{ width: '80%' }} />
            <div className={`${styles.skeletonCard__line} ${styles['skeletonCard__line--short']}`} />
            <div className={styles.skeletonCard__line} style={{ width: '45%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ResultsView({
  contentType,
  source,
  searchQuery,
  selectedTags,
  gameVersion,
  loader,
  sortBy,
  viewMode,
  page,
  onPage,
  onNavigate,
}: ResultsViewProps) {
  const navigate = useNavigate();
  const { state: instState } = useInstances();
  const { t } = useI18n();

  const [mods, setMods] = useState<ModResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [totalHits, setTotalHits] = useState(0);
  const [retry, setRetry] = useState(0);
  const effectiveQuery = searchQuery.trim() || selectedTags.join(' ');
  const isSearch = !!(effectiveQuery || loader || gameVersion || sortBy !== 'relevance');

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(async () => {
      try {
        if (isSearch) {
          const [results, total] = await searchContent(source, {
            query: effectiveQuery,
            contentType,
            gameVersion,
            loader,
            tags: selectedTags,
            sortBy,
            offset: (page - 1) * PAGE_SIZE,
          });
          if (current) {
            setMods(results);
            setTotalHits(total);
          }
        } else {
          const results = await getBrowseContent(source, contentType);
          if (current) {
            setMods(results);
            setTotalHits(results.length);
          }
        }
      } catch (failure) {
        if (current) setError(formatError(failure));
      } finally {
        if (current) setLoading(false);
      }
    }, 220);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [contentType, source, isSearch, effectiveQuery, selectedTags, gameVersion, loader, sortBy, page, retry]);

  return (
    <div className={styles.view} aria-busy={loading}>
      {!instState.loading && instState.instances.length === 0 && (
        <div className={styles.warning}>
          <span className={styles.warning__icon}>
            <Icon name="warning" size={14} />
          </span>
          <span className={styles.warning__text}>
            {t('marketplace.needInstance')}
          </span>
          <Button variant="secondary" size="sm" onClick={() => navigate('/instances/new')}>
            {t('marketplace.newInstance')}
          </Button>
        </div>
      )}

      {loading ? (
        <SkeletonGrid />
      ) : error ? (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <Button variant="secondary" size="sm" onClick={() => setRetry((attempt) => attempt + 1)}>
            {t('common.retry')}
          </Button>
        </div>
      ) : mods.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyState__icon}>
            {searchQuery || selectedTags.length > 0 ? <Icon name="search" size={16} /> : <Icon name="cube" size={16} />}
          </div>
          <div className={styles.emptyState__title}>
            {searchQuery || selectedTags.length > 0 ? t('marketplace.noResults') : t('marketplace.discoverContent')}
          </div>
          <div className={styles.emptyState__desc}>
            {searchQuery || selectedTags.length > 0
              ? t('marketplace.noResultsDesc')
              : t('marketplace.discoverDesc')}
          </div>
        </div>
      ) : (
        <>
          <div className={viewMode === 'grid' ? styles.galleryView : styles.listView}>
            {mods.map((mod) => (
              <ContentCard
                key={mod.slug}
                content={contentFromModResult(mod)}
                variant={viewMode === 'grid' ? 'gallery' : 'list'}
                onInstall={instState.instances.length > 0 ? () => onNavigate(mod.slug) : undefined}
                onNavigate={onNavigate}
              />
            ))}
          </div>

          {isSearch && totalHits > PAGE_SIZE && (
            <Pagination
              current={page}
              total={Math.max(1, Math.ceil(totalHits / PAGE_SIZE))}
              onPage={onPage}
            />
          )}
        </>
      )}
    </div>
  );
}
