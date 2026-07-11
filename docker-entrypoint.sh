#!/bin/sh
set -eu

database_path="${DB_PATH:-/data/timeclock.sqlite}"
data_directory="/data"

fail() {
  echo "Bebu Home Clock: $*" >&2
  exit 1
}

check_database_directory() {
  [ "$database_path" = ":memory:" ] && return 0

  database_directory="$(dirname "$database_path")"
  if [ "$(id -u)" = "0" ]; then
    gosu node mkdir -p "$database_directory" ||
      fail "cannot create the database directory '$database_directory' as the node user. Mount writable storage under /data or fix the host directory permissions."
    if ! gosu node test -w "$database_directory" || ! gosu node test -x "$database_directory"; then
      fail "database directory '$database_directory' is not writable and searchable by the node user (UID $(id -u node), GID $(id -g node))."
    fi
  else
    mkdir -p "$database_directory" ||
      fail "cannot create the database directory '$database_directory' as UID $(id -u), GID $(id -g)."
    if ! test -w "$database_directory" || ! test -x "$database_directory"; then
      fail "database directory '$database_directory' is not writable and searchable by UID $(id -u), GID $(id -g)."
    fi
  fi

  if [ "$(id -u)" = "0" ]; then
    probe="$(gosu node mktemp "$database_directory/.bebu-write-test.XXXXXX")" ||
      fail "cannot create a test file in '$database_directory' as the node user. Check that the mount is writable."
    gosu node rm -f "$probe" || fail "cannot remove the database-directory test file '$probe'."
  else
    probe="$(mktemp "$database_directory/.bebu-write-test.XXXXXX")" ||
      fail "cannot create a test file in '$database_directory' as UID $(id -u), GID $(id -g)."
    rm -f "$probe" || fail "cannot remove the database-directory test file '$probe'."
  fi
}

repair_database_file() {
  file="$1"
  [ ! -L "$file" ] ||
    fail "refusing to use symbolic link '$file' as a SQLite database file."
  [ -e "$file" ] || return 0

  if gosu node test -r "$file" && gosu node test -w "$file"; then
    return 0
  fi

  [ -f "$file" ] ||
    fail "expected '$file' to be a regular SQLite file."

  chown -h node:node "$file" ||
    fail "cannot make '$file' readable and writable by the node user."
  if ! gosu node test -r "$file" || ! gosu node test -w "$file"; then
    fail "'$file' remains inaccessible to the node user after its ownership was repaired."
  fi
}

check_database_file() {
  file="$1"
  if [ -L "$file" ] && [ ! -e "$file" ]; then
    fail "SQLite path '$file' is a dangling symbolic link."
  fi
  [ -e "$file" ] || return 0

  if [ "$(id -u)" = "0" ]; then
    if ! gosu node test -r "$file" || ! gosu node test -w "$file"; then
      fail "SQLite file '$file' is not readable and writable by the node user (UID $(id -u node), GID $(id -g node))."
    fi
  elif ! test -r "$file" || ! test -w "$file"; then
    fail "SQLite file '$file' is not readable and writable by UID $(id -u), GID $(id -g)."
  fi
}

if [ "$(id -u)" = "0" ]; then
  if [ "$database_path" != ":memory:" ]; then
    mkdir -p "$data_directory" || fail "cannot create '$data_directory'."
    [ ! -L "$data_directory" ] || fail "refusing to use symbolic link '$data_directory' as the container data directory."
    if ! gosu node test -w "$data_directory" || ! gosu node test -x "$data_directory"; then
      chown node:node "$data_directory" ||
        fail "cannot make '$data_directory' writable by the node user. Check that the bind mount is writable, or run 'chown $(id -u node):$(id -g node) <host-data-directory>' on the Docker host."
      if ! gosu node test -w "$data_directory" || ! gosu node test -x "$data_directory"; then
        fail "'$data_directory' remains unusable by the node user (UID $(id -u node), GID $(id -g node))."
      fi
    fi

    if [ "$(dirname "$database_path")" = "$data_directory" ]; then
      repair_database_file "$database_path"
      repair_database_file "$database_path-wal"
      repair_database_file "$database_path-shm"
      repair_database_file "$database_path-journal"
    fi
  fi

  check_database_directory
  if [ "$database_path" != ":memory:" ]; then
    check_database_file "$database_path"
    check_database_file "$database_path-wal"
    check_database_file "$database_path-shm"
    check_database_file "$database_path-journal"
  fi
  exec gosu node "$@"
fi

check_database_directory
if [ "$database_path" != ":memory:" ]; then
  check_database_file "$database_path"
  check_database_file "$database_path-wal"
  check_database_file "$database_path-shm"
  check_database_file "$database_path-journal"
fi
exec "$@"
