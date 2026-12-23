import { EXTERNAL_LINK_REL, OPENBOT_LINKS } from "../../lib/landing-links";

export function YourWorkStaysOnYourComputer() {
  return (
    <>
      <p>
        OpenBot keeps your workspaces, conversations, attachments, browser data and team data on the computer that runs
        it. They go into a SQLite database in your own home directory. When you run OpenBot on your own computer, there
        is no copy on our side. A hosted server is different: it runs on a machine that we rent for you. When its plan
        ends with no refund, we keep its data for 14 days. For a virtual server, that copy is an encrypted archive in
        the EU.
      </p>

      <h2>What that rules out</h2>
      <p>
        When you run OpenBot on your own computer, we cannot read your chats. We cannot hand them to anyone who asks us,
        because we do not hold them. If you delete the database, the conversation is gone rather than merely hidden.
      </p>
      <p>
        On a hosted server, your chats are on a machine that we rent for you, so this promise does not apply in the same
        way. Our account service does not receive them. But we manage the machine: an operator can copy its disk to move
        the server, and we keep the key to the encrypted archive that follows the end of a plan.
      </p>
      <p>
        It also changes who is responsible for backups. On your own computer, nothing is uploaded, so nothing is
        restored for you. For a hosted server, the data comes back if you renew the plan in those 14 days. That trade is
        the point, but it is worth knowing before you rely on it.
      </p>

      <h2>The one thing it does not rule out</h2>
      <p>
        Local-first is a claim about storage, not about the network. Your agents still talk to model providers, and
        whatever you send an agent reaches the provider you pointed it at. Pages you open in the built-in browser still
        load from the internet. Plugins can still make requests.
      </p>
      <p>
        The honest version of the promise is narrower than the slogan: OpenBot adds no hop of its own between your agent
        and the model provider you connect. Images and videos that you make with OpenBot credits are the exception:
        those requests go through OpenBot to a media generation service. We wrote down exactly which data leaves your
        machine and why in the{" "}
        <a href={OPENBOT_LINKS.privacy} target="_blank" rel={EXTERNAL_LINK_REL}>
          privacy notes
        </a>
        .
      </p>

      <h2>What an account is for</h2>
      <p>
        You can sign in, and some things do need one: your profile and avatar, host configuration, team memberships,
        invitations and the logical sessions that let devices find each other. The account also holds your credit
        balance and a record of credit use and, if you buy a plan or credits, your billing records. That list is
        deliberately short. Chats, files and commands are not on it.
      </p>
      <p>
        Your database stays the source of truth. The account is not a cache of your work that happens to live elsewhere;
        it is the small amount of shared state that two machines need in order to agree they belong to the same person.
      </p>
    </>
  );
}
