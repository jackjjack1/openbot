import { ArticleImage } from "../../components/content/ArticleMedia";
import agentDetail from "./media/openbot-marketplace/agent-detail.png";
import githubPlugin from "./media/openbot-marketplace/github-plugin.png";
import marketplace from "./media/openbot-marketplace/marketplace.png";

const GUIDE_TITLE = "How to Use the OpenBot Marketplace: Agents, Skills, and Apps";

export function OpenBotMarketplace() {
  return (
    <>
      <p>
        A useful agent takes more than a name. It needs instructions for the work it does, and it may have skills or
        routines too. The OpenBot Marketplace lets you add an agent someone else has shared, and find apps and skills
        for your own agents. You can also share an agent you have built with a link.
      </p>

      <h2>Browse the Marketplace</h2>
      <p>
        In the desktop app, click the Marketplace icon, a storefront, in the rail on the left. The Marketplace has three
        tabs: <strong>Agents</strong>, <strong>Skills</strong>, and <strong>Apps</strong>. You can browse the listings
        by category or search for a creator or item by name. Open a listing to see what it does before adding it.
      </p>
      <ArticleImage
        src={marketplace}
        alt="OpenBot Marketplace with the Agents tab selected and the Apps and Skills tabs visible. Agent listings are grouped by category."
        width={2488}
        height={1632}
        mountOn={GUIDE_TITLE}
        caption="Agents, skills, and apps each have their own Marketplace tab."
      />

      <h2>Add an Agent from the Marketplace</h2>
      <p>
        In the <strong>Agents</strong> tab, open a listing and read its instructions. They tell you what the agent is
        meant to do and how it approaches the work. A listing may also include skills (playbooks for particular tasks)
        and routines (tasks the agent can run on a schedule).
      </p>
      <ArticleImage
        src={agentDetail}
        alt="The Change Reviewer agent listing, showing its instructions, skills, and Add agent button."
        width={2488}
        height={1632}
        mountOn={GUIDE_TITLE}
        caption="Read the agent’s instructions and check its included skills and routines before installing."
      />
      <p>
        If the setup fits, select <strong>Add agent</strong>. OpenBot adds a copy of the agent setup, not the creator’s
        conversations, memories, model settings, or workspace files. Choose the provider you want to use and adjust the
        instructions for your project. Check its routines too: ones marked active in the shared setup stay active when
        installed.
      </p>

      <h2>Add an App or Skill to an Agent</h2>
      <p>
        An app connects your agents to another tool or service. Open an app listing to see what it can do and the
        example tasks it supports. Then select <strong>Connect</strong>. If the app includes skills, OpenBot adds them
        to your current agent. The app connection itself is saved on the computer running OpenBot. Some apps also need
        you to sign in or provide a credential before they can work.
      </p>
      <ArticleImage
        src={githubPlugin}
        alt="The GitHub app listing, with its status, a short description, and the Connect GitHub button."
        width={2488}
        height={640}
        mountOn={GUIDE_TITLE}
        caption="The GitHub listing shows what your agents can use after you connect your account."
      />
      <p>
        A skill is a set of instructions for a particular kind of task. In the <strong>Skills</strong> tab, open a
        listing and select <strong>Add to agents</strong>. Then choose one or more agents and confirm. A skill guides
        how the agent works; an app gives it a connection to another service.
      </p>
      <p>
        Check what access an app needs before connecting it. GitHub, for example, needs no personal access token. You
        connect your account, then choose the repositories where the OpenBot GitHub App is installed. Give it only the
        access you are comfortable sharing.
      </p>

      <h2>Share Your Agent with a Link</h2>
      <p>
        To share an agent, right-click it in the agent list, open <strong>More</strong>, and select{" "}
        <strong>Publish agent</strong>. Before publishing, check the agent’s full instructions, skills, and routines in
        its settings. Remove any credentials or private details from that setup, and make sure its routines are suitable
        for someone else to run.
      </p>
      <p>
        Select <strong>Publish</strong> when you are ready. OpenBot creates a page for the agent and copies its link.
        Anyone with the link can see the agent’s instructions, skills, and routines, with your account name as the
        creator, and add a copy to their own OpenBot. Files and memories are not published. The agent does not appear in
        the Marketplace.
      </p>
      <p>
        To share a newer version, open <strong>Publish agent</strong> again and select <strong>Update</strong>. To stop
        sharing, select <strong>Unpublish</strong>. The link then no longer works.
      </p>
    </>
  );
}
