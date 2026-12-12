package cn.jiuguan;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Objects;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.CoreErrorCode;
import org.flywaydb.core.api.MigrationInfo;
import org.flywaydb.core.api.MigrationState;
import org.flywaydb.core.api.exception.FlywayValidateException;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
class AchievementMigrationRecovery {
    private static final String VERSION = "30";
    private static final String SCRIPT = "V30__capture_achievement_settlements.sql";
    private static final int ORIGINAL_V30_CHECKSUM = 789472978;
    private static final int REPLAYABLE_V30_CHECKSUM = 1006079222;

    @Bean
    FlywayMigrationStrategy achievementMigrationStrategy() {
        return AchievementMigrationRecovery::migrateWithRecoveryLock;
    }

    private static void migrateWithRecoveryLock(Flyway flyway) {
        try (var connection = flyway.getConfiguration().getDataSource().getConnection()) {
            String table = historyTable(flyway, connection);
            String lockName = recoveryLockName(table);
            boolean first = acquireLock(connection, lockName, 0);
            if (!first && !acquireLock(connection, lockName, 60)) {
                throw new IllegalStateException("Timed out waiting for Flyway V30 recovery lock");
            }
            try {
                try {
                    flyway.migrate();
                } catch (FlywayValidateException validationFailure) {
                    // A waiter validates the previous startup's result. It must not clear
                    // a new failure from the attempt that it just waited for.
                    if (!first) throw validationFailure;
                    recoverV30(flyway, connection, table);
                    flyway.migrate();
                }
            } finally {
                releaseLock(connection, lockName);
            }
        } catch (SQLException failure) {
            throw new IllegalStateException("Could not run Flyway V30 recovery", failure);
        }
    }

    private static String historyTable(Flyway flyway, Connection connection) throws SQLException {
        var config = flyway.getConfiguration();
        String schema = config.getDefaultSchema();
        if (schema == null) {
            String[] schemas = config.getSchemas();
            schema = schemas.length == 0 ? connection.getCatalog() : schemas[0];
        }
        String table = quoteIdentifier(config.getTable());
        return schema == null ? table : quoteIdentifier(schema) + "." + table;
    }

    private static String recoveryLockName(String table) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            // MySQL lock names have a 64-character limit and are server-wide.
            return HexFormat.of().formatHex(digest.digest(("jiuguan:flyway:v30:" + table).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException failure) {
            throw new IllegalStateException("SHA-256 unavailable", failure);
        }
    }

    private static boolean acquireLock(Connection connection, String name, int timeout) throws SQLException {
        try (var statement = connection.prepareStatement("SELECT GET_LOCK(?, ?)")) {
            statement.setString(1, name);
            statement.setInt(2, timeout);
            try (var result = statement.executeQuery()) {
                if (result.next()) {
                    int acquired = result.getInt(1);
                    if (!result.wasNull()) return acquired == 1;
                }
                throw new SQLException("MySQL did not return a lock result");
            }
        }
    }

    private static void releaseLock(Connection connection, String name) throws SQLException {
        try (var statement = connection.prepareStatement("SELECT RELEASE_LOCK(?)")) {
            statement.setString(1, name);
            try (var result = statement.executeQuery()) {
                if (result.next() && result.getInt(1) == 1) return;
                throw new SQLException("MySQL did not release the recovery lock");
            }
        } catch (SQLException failure) {
            // A pooled connection must not retain a session lock when returned to the pool.
            try {
                connection.abort(Runnable::run);
            } catch (SQLException abortFailure) {
                failure.addSuppressed(abortFailure);
            }
            throw failure;
        }
    }

    private static void recoverV30(Flyway flyway, Connection connection, String table) {
        var problems = flyway.validateWithResult().invalidMigrations.stream()
            .filter(problem -> problem.errorDetails.errorCode != CoreErrorCode.RESOLVED_VERSIONED_MIGRATION_NOT_APPLIED)
            .toList();
        if (problems.size() != 1 || !VERSION.equals(problems.getFirst().version)) return;

        var error = problems.getFirst().errorDetails.errorCode;
        if (error != CoreErrorCode.CHECKSUM_MISMATCH && error != CoreErrorCode.FAILED_VERSIONED_MIGRATION) return;
        // The SQL change between these known versions only adds IF NOT EXISTS to the DDL.
        Arrays.stream(flyway.info().applied())
            .filter(migration -> migration.isVersioned() && VERSION.equals(migration.getVersion().getVersion()))
            .filter(migration -> SCRIPT.equals(migration.getScript())
                && migration.isDescriptionMatching() && migration.isTypeMatching()
                && Objects.equals(migration.getResolvedChecksum(), REPLAYABLE_V30_CHECKSUM))
            .findFirst()
            .ifPresent(migration -> {
                if (error == CoreErrorCode.CHECKSUM_MISMATCH && migration.getState() == MigrationState.SUCCESS
                    && Objects.equals(migration.getAppliedChecksum(), ORIGINAL_V30_CHECKSUM)) {
                    writeV30History(connection, table, migration, true);
                } else if (error == CoreErrorCode.FAILED_VERSIONED_MIGRATION && migration.getState() == MigrationState.FAILED
                    && (Objects.equals(migration.getAppliedChecksum(), ORIGINAL_V30_CHECKSUM)
                        || Objects.equals(migration.getAppliedChecksum(), REPLAYABLE_V30_CHECKSUM))) {
                    // Keep the partially installed schema and replay the idempotent migration.
                    writeV30History(connection, table, migration, false);
                }
            });
    }

    private static void writeV30History(Connection connection, String table, MigrationInfo migration, boolean success) {
        try {
            String operation = success ? "UPDATE " + table + " SET checksum = ?" : "DELETE FROM " + table;
            String condition = """
                 WHERE version = ? AND script = ? AND description = ? AND type = 'SQL'
                   AND installed_rank = ? AND installed_on = ? AND success = ? AND checksum = ?
                """;
            try (var statement = connection.prepareStatement(operation + condition)) {
                int index = 1;
                if (success) statement.setInt(index++, REPLAYABLE_V30_CHECKSUM);
                statement.setString(index++, VERSION);
                statement.setString(index++, SCRIPT);
                statement.setString(index++, migration.getDescription());
                statement.setInt(index++, migration.getInstalledRank());
                statement.setTimestamp(index++, new Timestamp(migration.getInstalledOn().getTime()));
                statement.setBoolean(index++, success);
                statement.setInt(index, migration.getAppliedChecksum());
                statement.executeUpdate();
            }
            if (!connection.getAutoCommit()) connection.commit();
        } catch (SQLException failure) {
            throw new IllegalStateException("Could not recover Flyway V30 history", failure);
        }
    }

    private static String quoteIdentifier(String identifier) {
        return "`" + identifier.replace("`", "``") + "`";
    }
}
