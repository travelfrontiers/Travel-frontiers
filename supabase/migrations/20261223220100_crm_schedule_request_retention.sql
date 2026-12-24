-- Install only after checking the first migration with select tf_retention.cleanup_requests().
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('tf-expire-unconverted-requests', '15 3 * * *',
                     'select tf_retention.cleanup_requests(true)');
