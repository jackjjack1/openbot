CREATE INDEX hosted_sites_tombstones ON hosted_sites(status, updated_at) WHERE status IN ('deleted', 'expired');
