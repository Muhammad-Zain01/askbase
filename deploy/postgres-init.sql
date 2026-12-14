-- The image bootstraps as postgres. Only the application role needs remote access.
\getenv app_password POSTGRES_PASSWORD
CREATE ROLE askbase LOGIN PASSWORD :'app_password';
ALTER ROLE postgres PASSWORD NULL;
ALTER DATABASE askbase OWNER TO askbase;
