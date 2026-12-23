### Fixed

- Agents now find and use a Bitwarden login for an `http://` website, such as a router or an intranet site. On an
  `http://` page, the host and port must be the same as in the saved address. The login also fills on `https://`
  pages of the same host name; with Match detection "Host", the port must be the same there too. A login saved for
  an HTTPS website still does not fill on an `http://` page.
