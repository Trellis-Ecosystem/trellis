/** Stop accepting work, drain the poll, then release SQLite exactly once. */
export function createShutdown({ ingester, server, store }) {
  let shutdownPromise
  return function shutdown() {
    if (!shutdownPromise) {
      const stopped = ingester.stop()
      const closed = new Promise((resolve, reject) => {
        server.close((error) => error && error.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve())
        server.closeAllConnections()
      })
      shutdownPromise = Promise.allSettled([stopped, closed]).then((results) => {
        store.db.close()
        const failure = results.find((result) => result.status === 'rejected')
        if (failure) throw failure.reason
      })
    }
    return shutdownPromise
  }
}
