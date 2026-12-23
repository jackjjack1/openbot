### Fixed

- When an agent makes a workflow too large, it now learns which limit it reached and by how much, for
  example 200 nodes, with notes, texts and shapes included. It also knows the node limit before it
  starts. Before, one general error covered every cause, so the agent had to find the limit by trial
  and error. A server must also be on this version.
