### Fixed

- "Find models" for a custom provider now reads image support from endpoints such as Fireworks, and
  sets "Accepts" to "Images" or "Text only". Before, it ignored this value, so agents on Pi could not
  see images with these models until you selected "Images" yourself. For a model that you added
  before, edit the provider, select "Find models" and then "Submit". On a joined server, the server
  must also be on the new version.
