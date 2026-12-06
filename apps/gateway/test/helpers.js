export function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve(server.address().port);
    });
  });
}

export function stop(server) {
  return new Promise(function (resolve) {
    server.close(function () {
      resolve();
    });
    if (server.closeAllConnections) server.closeAllConnections();
  });
}
