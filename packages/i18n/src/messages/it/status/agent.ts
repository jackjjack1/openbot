import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/agent";

export const messages = {
  "status.agent.followUpsFailedTitle": "Correggi i controlli di {pull}",
  "status.agent.followUpsFailedReason": "Un controllo GitHub non è riuscito sull’ultimo commit.",
  "status.agent.mcpToolApproval": "Usa l’app {app}: {tool}",
  "status.agent.mcpConsentAllowOnce": "Consenti una volta",
  "status.agent.mcpConsentAllowOnceDetail": "Consenti questa richiesta di {name}.",
  "status.agent.mcpConsentAllowAlways": "Consenti sempre",
  "status.agent.mcpConsentAllowAlwaysDetail": "Ricorda questo accesso per le prossime richieste di {name}.",
  "status.agent.mcpConsentDecline": "Non consentire",
  "status.agent.mcpConsentDeclineDetail": "L'accesso resta bloccato.",
  "status.agent.claudeWriteOutside":
    "Scrivi {path}, fuori dal workspace dell’agente, dalla cartella condivisa e dalle cartelle temporanee.",
  "status.agent.contextCleared": "Contesto cancellato. Qui inizia una nuova chat.",
  "status.agent.instructionsChanged": "Ha aggiornato le sue istruzioni",
  "status.agent.modelSwitchedForLimit": "Limite di utilizzo raggiunto. Passato a {model}.",
  "status.agent.modelSwitchedForLimitStartedWork":
    "Limite di utilizzo raggiunto dopo l’inizio del lavoro. Il lavoro è continuato su {model}, il primo modello disponibile nell’ordine dei modelli di riserva.",
  "status.agent.modelReturnedAfterLimit": "Limite di utilizzo terminato. Tornato a {model}.",
  "status.agent.modelTriedAfterLimit":
    "Tornato a {model} per riprovare. Il provider non indica se il limite di utilizzo è terminato.",
  "status.agent.routineSkippedRunOpen": "Saltata: l'ultima esecuzione non era finita",
  "status.agent.routineSkippedRunQueued": "Saltata: l'ultima esecuzione è ancora in coda",
  "status.agent.routineSkippedRunWaitsOtherWork":
    "Saltata: l'ultima esecuzione attende che finisca altro lavoro dell'agente",
  "status.agent.routineSkippedRunWaitsUsageLimit":
    "Saltata: l'ultima esecuzione attende la fine del limite di utilizzo",
  "status.agent.routineSkippedRunWaitsSignIn": "Saltata: l'ultima esecuzione attende un accesso al provider",
  "status.agent.routineSkippedRunWaitsComputer":
    "Saltata: l'ultima esecuzione attende capacità libera sul computer che esegue OpenBot",
  "status.agent.routineSkippedRunWaitsProvider": "Saltata: l'ultima esecuzione attende l'avvio del provider",
  "status.agent.routineSkippedUsageLimit": "Saltata: limite di utilizzo raggiunto",
  "status.agent.modelSwitchedForError": "Errore del provider. Passato a {model}.",
  "status.agent.modelSwitchedForNoAnswer": "{previous} ha terminato il turno senza risposta. Passato a {model}.",
  "status.agent.modelSwitchedForSpentBalance":
    "{previous} non ha più crediti. Passaggio a {model}. Per usarlo di nuovo, aggiungi crediti e poi selezionalo.",
  "status.agent.modelSwitchedForNoLicense":
    "Google dice che il tuo account non può usare {previous}. Passaggio a {model}. Per riprovare, selezionalo.",
  "status.agent.modelReturnedAfterError": "Tornato a {model} dopo l’errore del provider.",
  "status.agent.modelReturnedWhenListed": "{model} è di nuovo disponibile. Tornato a questo modello.",
  "status.agent.modelSwitchedForRemovedModel": "{previous} non è più disponibile. Passato a {model}.",
  "status.agent.marketplaceSuggested": "Ha suggerito un’app del Marketplace: {app}.",
  "status.agent.settingShown": "Ha mostrato un'impostazione: {setting}.",
  "status.agent.channelMemberAdded": "{agent} ha aggiunto {member} al canale. Lo ha chiesto {person}.",
  "status.agent.channelMemberRemoved": "{agent} ha rimosso {member} dal canale. Lo ha chiesto {person}.",
  "status.agent.channelInstructionsChanged": "{agent} ha modificato le istruzioni del canale. Lo ha chiesto {person}.",
  "status.agent.channelRoutineCreated": "{agent} ha creato la routine {routine}. Lo ha chiesto {person}.",
  "status.agent.channelRoutineUpdated": "{agent} ha modificato la routine {routine}. Lo ha chiesto {person}.",
  "status.agent.channelRoutineDeleted": "{agent} ha eliminato la routine {routine}. Lo ha chiesto {person}.",
  "status.agent.channelTaskCancelled":
    "{agent} ha annullato l’attività «{task}» e le sue sottoattività. Lo ha chiesto {person}.",
  "status.agent.screenCaptureScreen":
    "Acquisizione dello schermo principale e invio dell'immagine al modello dell'agente.",
  "status.agent.screenCaptureChannel":
    "L'immagine appare nel canale {channel} e ogni membro di questo server che legge il canale può vederla.",
  "status.agent.creditImageApproval": "Genera un’immagine con {model}. Costa {credits} crediti.",
  "status.agent.creditVideoApproval": "Genera un video con {model}. Costa {credits} crediti.",
  "status.agent.creditMediaChannel":
    "Il risultato appare nel canale {channel} e ogni membro di questo server che legge il canale può vederlo.",
  "status.agent.creditsHoldBalance": "Usa {credits} crediti e il saldo è di {balance} crediti.",
  "status.agent.creditsHoldAgentsOff": "Gli agenti di questo server non possono usare i crediti.",
  "status.agent.screenCapturePermissionNext":
    "Poi macOS può chiederti di consentire a OpenBot la registrazione dello schermo.",
  "status.agent.screenCaptureDisplay":
    "Acquisizione dello schermo {name} e invio dell'immagine al modello dell'agente.",
  "status.agent.screenCaptureWindow":
    "Acquisizione della finestra {name} e invio dell'immagine al modello dell'agente.",
  "status.agent.screenCaptureRegion":
    "Acquisizione dell'area dello schermo a {x}, {y}, {width} × {height} punti e invio dell'immagine al modello dell'agente.",
  "status.agent.vaultCardPayment":
    "Paga {amount} a {site} con la carta salvata {card}: {item}. Dopo la tua approvazione, gli agenti possono usare questa carta su questo sito entro i limiti della carta. Rimuovi il sito in Impostazioni server > Vault.",
  "status.agent.vaultCardFillNoAmount":
    "Compila la carta salvata {card} su {site}. La pagina non mostra alcun importo. Dopo la tua approvazione, gli agenti possono usare questa carta su questo sito entro i limiti della carta. Rimuovi il sito in Impostazioni server > Vault.",
  "status.agent.vaultCardUsed": "Carta {card} compilata su {site} per {amount}: {item}",
  "status.agent.solveSecurityCheck":
    "Consenti a questo agente di risolvere i controlli di sicurezza (CAPTCHA) di {site}. Dopo l'approvazione, lo farà anche nelle attività e nelle routine successive. Per interrompere, elimina la memoria di {site} nelle impostazioni dell'agente. Rifiuta per risolvere tu questo controllo.",
  "status.agent.reportProblem":
    "Diventerà una issue pubblica su GitHub, con la versione dell'app e il tuo sistema. Il tuo nome non viene mostrato.",
  "status.agent.reportPhoneProblem":
    "Diventerà una issue pubblica su GitHub, con la versione dell'app, il tuo sistema e la versione, il sistema e il log di assistenza del tuo telefono. Il tuo nome non viene mostrato.",
  "status.agent.sendIdea": "Diventa una issue pubblica su GitHub. Il tuo nome non viene mostrato.",
  "status.agent.feedbackRecentErrors": "Errori recenti nella chat:",
  "status.agent.feedbackSameAs": "Si aggiunge alla issue #{issue}",
  "status.agent.feedbackKnown": "Inviato al team di OpenBot: {title}\nGià segnalato",
  "status.agent.feedbackKnownIssue": "Inviato al team di OpenBot: {title}\nGià seguito nella issue #{issue}",
  "status.agent.feedbackDone": "Inviato al team di OpenBot: {title}\nFatto",
  "status.agent.feedbackDoneVersion": "Inviato al team di OpenBot: {title}\nFatto in OpenBot {version}",
  "status.agent.feedbackSent": "Inviato al team di OpenBot: {title}",
  "status.agent.feedbackWithdrawn": "Rimosso da GitHub: {title}",
  "status.agent.feedbackWithdrawCommand": "Rimuovi la segnalazione #{issue} da GitHub",
  "status.agent.feedbackWithdrawReason":
    "Nessuno potrà più vedere questa segnalazione su GitHub. Non puoi annullare l’operazione. Per correggerla, l’agente può inviare una segnalazione corretta.",
  "status.agent.feedbackWithdrawing": "Rimozione della segnalazione da GitHub…",
  "status.agent.serverInstallCommand":
    "Crea un comando monouso che installa OpenBot su un altro computer come server {name} e lo collega al tuo account. L'agente lo esegue lì.",
  "status.agent.serverInstallCard": "Comando di installazione per il server {name}",
  "status.agent.browserProfileNamed":
    "Sposta {agents} nel profilo del browser {profile}. Ricevono i suoi accessi e cookie. Le loro schede aperte si chiudono.",
  "status.agent.commitCoAuthorOff": "Non aggiungere più OpenBot come coautore nei commit di tutti gli agenti.",
  "status.agent.commitCoAuthorOn": "Aggiungere di nuovo OpenBot come coautore nei commit di tutti gli agenti.",
  "status.agent.browserProfileNew":
    "Crea il nuovo profilo del browser {profile} e sposta {agents} lì. Non ha accessi. Le loro schede aperte si chiudono.",
  "status.agent.browserProfileShared":
    "Sposta {agents} nel profilo del browser condiviso. Ricevono i suoi accessi e cookie. Le loro schede aperte si chiudono.",
  "status.agent.browserProfileOwn":
    "Dai a {agents} un profilo del browser proprio per ciascuno. Le loro schede aperte si chiudono.",
  "status.agent.addFolders": "Consenti a {agent} di modificare i file in {folders}.",
  "status.agent.newAgentFolders": "Crea l’agente {agent} e consentigli di modificare i file in {folders}.",
  "status.agent.feedbackSending": "Invio del tuo feedback al team di OpenBot…",
  "status.agent.workflowDelete":
    "Elimina il flusso di lavoro {title} con le sue esecuzioni e versioni. I suoi passaggi aperti si fermano.",
  "status.agent.deleteAgents": "Elimina {agents} con le loro chat e i loro file. Non puoi annullare l'operazione.",
  "status.agent.deleteAgentsWithProviderHistory":
    "Elimina {agents} con le loro chat, i loro file e la cronologia del provider. Codex archivia soltanto le sue chat e parte della cronologia del provider può restare. Non puoi annullare l'operazione.",
  "status.agent.nearSignatureReceived": "OpenBot ha ricevuto la firma. Puoi chiudere questa scheda.",
  "status.agent.nearSignatureUnknown": "OpenBot non sta aspettando questa firma. Avviala di nuovo in OpenBot.",
  "status.agent.nearPayment": "Pagamento di {amount} {symbol} a {recipient} dal wallet crypto, per {domain}: {reason}",
  "status.agent.nearPaymentSending": "Pagamento di {amount} per {domain}: {reason}",
  "status.agent.nearPaymentPaid": "Pagato {amount} per {domain}: {reason}",
  "status.agent.nearPaymentNotPaid": "Non pagato: {amount} per {domain}: {reason}",
  "status.agent.nearPaymentUncertain": "Non confermato: {amount} per {domain}: {reason}",
  "status.agent.nearSummaryCreate":
    "Tutti gli agenti possono pagare fino a {amount} USD al giorno. Puoi cambiarlo in seguito in OpenBot.",
  "status.agent.nearSummaryGrant":
    "Consenti a questa app OpenBot di pagare dal wallet per {days} giorni, entro le tue regole.",
  "status.agent.nearSummaryBudget": "Imposta il budget giornaliero del wallet a {amount} USD.",
  "status.agent.nearSummaryAutoPay":
    "Consenti a OpenBot di pagare senza la tua firma quando una regola di pagamento lo permette. Per gli altri pagamenti ti viene comunque chiesto in chat.",
  "status.agent.nearSummaryManualPay":
    "Non resta nessuna regola di pagamento. OpenBot chiederà di nuovo la tua firma per ogni pagamento.",
  "status.agent.nearSummaryPayment": "Approva il pagamento di {amount} a {recipient}.",
  "status.agent.nearSummaryFreeze": "Gli agenti non possono pagare da questo wallet finché non riprendi i pagamenti.",
  "status.agent.nearSummaryUnfreeze": "Gli agenti possono di nuovo pagare da questo wallet, entro le tue regole.",
  "status.agent.screenCaptureProgress": "Richiesta di acquisizione dello schermo…",
  "status.agent.screenCaptureReviewing": "Analisi dell'acquisizione dello schermo…",
  "status.agent.meetSearchNotConnected":
    "Non ho potuto cercare sul web. La ricerca web nelle chiamate richiede ChatGPT. Connettilo o attivalo in Impostazioni server → Provider.",
  "status.agent.meetSearchUsageLimit":
    "Non ho potuto cercare sul web. L'account ChatGPT ha raggiunto il suo limite di utilizzo. Chiedimelo di nuovo dopo il ripristino del limite.",
  "status.agent.meetSearchBusy":
    "Non ho potuto cercare sul web. Sono in corso troppe ricerche. Chiedimelo di nuovo tra un minuto.",
  "status.agent.meetSearchFailed":
    "La ricerca web non è terminata. Chiedimelo di nuovo. Se non riesce ancora, controlla ChatGPT in Impostazioni server → Provider.",
  "status.agent.browserOpening": "Apertura di una pagina web…",
  "status.agent.browserReading": "Lettura della pagina web…",
  "status.agent.browserClicking": "Clic sulla pagina web…",
  "status.agent.browserTyping": "Digitazione nella pagina web…",
  "status.agent.browserActing": "Uso della pagina web…",
  "status.agent.browserPaying": "Invio del pagamento…",
  "status.agent.browserReviewing": "Analisi della pagina web…",
  "status.agent.memoriesSearching": "Ricerca nelle sue memorie…",
  "status.agent.chatsSearching": "Ricerca nelle sue chat precedenti…",
  "status.agent.memoriesSearched": {
    one: "Ha cercato nelle sue memorie: {count} trovata",
    other: "Ha cercato nelle sue memorie: {count} trovate",
  },
  "status.agent.memoriesUpdating": "Aggiornamento delle sue memorie…",
  "status.agent.skillUsing": "Uso della skill {name}…",
  "status.agent.backdropSetting": "Modifica dello sfondo…",
  "status.agent.dashboardUpdating": "Aggiornamento della Dashboard…",
  "status.agent.widgetUpdating": "Aggiornamento di un widget della schermata Home…",
  "status.agent.skillReading": "Lettura di una skill…",
  "status.agent.toolStepFailed":
    "Un passaggio con uno strumento non è riuscito; esamino il risultato e decido cosa provare dopo…",
  "status.agent.toolResultReviewing": "Esamino l’ultimo risultato dello strumento…",
  "status.agent.sourcesSearching": "Cerco informazioni aggiornate…",
  "status.agent.sourcesReviewing": "Esamino le fonti e le informazioni trovate…",
  "status.agent.informationGathering": "Raccolgo le informazioni pertinenti…",
  "status.agent.informationReviewing": "Esamino le informazioni raccolte…",
  "status.agent.workChecking": "Controllo il lavoro…",
  "status.agent.workReviewing": "Esamino i risultati della verifica…",
  "status.agent.changesMaking": "Apporto le modifiche richieste…",
  "status.agent.changesReviewing": "Esamino le modifiche apportate…",
  "status.agent.agentCoordinating": "Mi coordino con un altro agente…",
  "status.agent.agentResponseReviewing": "Esamino la risposta dell’altro agente…",
  "status.agent.commandRunningUnnamed": "Esecuzione di un comando…",
  "status.agent.toolStepWorking": "Eseguo il passaggio successivo con l’aiuto degli strumenti…",
  "status.agent.webSearching": "Ricerca sul web di «{query}»…",
  "status.agent.urlFetching": "Apertura di {host}…",
  "status.agent.fileReading": "Lettura di {name}…",
  "status.agent.filesReading": "Lettura dei file…",
  "status.agent.filesListing": "Esame di {path}…",
  "status.agent.filesLooking": "Esame dei file…",
  "status.agent.textSearching": "Ricerca di «{query}»…",
  "status.agent.filesSearchingText": "Ricerca nei file…",
  "status.agent.folderSizesMeasuring": "Misurazione delle dimensioni delle cartelle…",
  "status.agent.diskSpaceChecking": "Controllo dello spazio libero su disco…",
  "status.agent.processesChecking": "Controllo dei processi in esecuzione…",
  "status.agent.gitChecking": "Controllo del repository Git…",
  "status.agent.commandRunning": "Esecuzione di {program}…",
  "status.agent.memoryChanges": "Memorie: {saved} salvate, {updated} aggiornate, {forgotten} dimenticate.",
  "status.agent.memoryChangesWithConflicts":
    "Memorie: {saved} salvate, {updated} aggiornate, {forgotten} dimenticate, {notChanged} non modificate perché un altro thread le ha modificate prima.",
  "status.agent.mcpToolCall": "Eseguire lo strumento {tool} del server MCP {name}.",
  "status.agent.uiBlockClosedByMessage": "Chiuso da un nuovo messaggio",
  "status.agent.emailClosedByMessage": "L'email non è stata inviata. Chiuso da un nuovo messaggio.",
  "status.agent.apiKeyScope.label": "Salva per",
  "status.agent.apiKeyScope.vault": "Tutti gli agenti (Vault)",
  "status.agent.apiKeyScope.agent": "Solo questo agente",
  "status.agent.location.field": "La tua posizione",
  "status.agent.location.placeholder": "Città, indirizzo o luogo",
  "status.agent.location.submit": "Condividi",
  "status.agent.location.shared": "Posizione condivisa",
  "status.agent.health.field": "Salute",
  "status.agent.health.readPlaceholder": "Apri questa chat sul tuo iPhone per condividere",
  "status.agent.health.writePlaceholder": "Apri questa chat sul tuo iPhone per salvare",
  "status.agent.health.submit": "Invia",
  "status.agent.health.shared": "Dati sulla salute condivisi",
  "status.agent.health.saved": "Salvato in Salute",
  "status.agent.nextStepContinues":
    "L'agente si è fermato prima del passaggio successivo. Continua ({current} di {limit}).",
  "status.agent.planContinues": "Il piano ha passaggi aperti. L'agente continua ({current} di {limit}).",
  "status.agent.planStopped": "L'agente si è fermato con passaggi aperti nel piano. Invia un messaggio per continuare.",
  "status.agent.turnStopped": "L'agente si è fermato.",
  "status.agent.restartStopped":
    "OpenBot si è riavviato prima che l'agente finisse. Invia un messaggio per continuare.",
  "status.agent.restartContinues": "OpenBot si è riavviato prima che l'agente finisse. L'agente continua.",
  "status.agent.continuationLimitReached":
    "L'agente si è fermato prima di finire la richiesta. Non può più continuare da solo. Invia un messaggio per continuare.",
  "status.agent.compactionContinues":
    "La connessione si è interrotta mentre l'agente compattava il contesto. L'agente continua.",
  "status.agent.providerExitContinues": "L'agente si è fermato prima di finire la risposta. L'agente continua.",
  "status.agent.branchTitle": "Chat ramificata",
  "status.agent.gmailSend.title": "Inviare questa email?",
  "status.agent.gmailSend.from": "Da",
  "status.agent.gmailSend.to": "A",
  "status.agent.gmailSend.cc": "Cc",
  "status.agent.gmailSend.bcc": "Ccn",
  "status.agent.gmailSend.subject": "Oggetto",
  "status.agent.gmailSend.attachments": "Allegati",
  "status.agent.gmailSend.noSubject": "(nessun oggetto)",
  "status.agent.gmailSend.bodyCut": "L'email è più lunga. Apri la bozza in Gmail per leggerla tutta.",
  "status.agent.outlookSend.bodyCut": "L'email è più lunga. Apri la bozza in Outlook per leggerla tutta.",
  "status.agent.gmailSend.redirectedLinks":
    "Gmail ha cambiato i link qui sotto in link di reindirizzamento di Google. Il destinatario riceve i link di reindirizzamento. Per inviare i link originali, non inviare questa email e correggi la bozza in Gmail.",
  "status.agent.gmailSend.textVersion": "Le app di posta che mostrano solo testo semplice mostrano questa versione:",
  "status.agent.gmailSend.send": "Invia email",
  "status.agent.gmailSend.cancel": "Non inviare",
  "status.agent.gmailSend.sendAlways": "Invia, non chiedere più",
  "status.agent.gmailSend.automaticTitle": "Invio di questa email",
  "status.agent.emailSend.signature": "Firma",
  "status.agent.emailSend.noSignature": "Nessuna. Questa casella non ha una firma predefinita.",
  "status.agent.emailSend.signatureUnread": "Nessuna. OpenBot non ha potuto leggere le firme.",
  "status.agent.emailSend.original": "Messaggio originale",
  "status.agent.emailSend.originalNewPeople": "Non incluso. Un destinatario non è nell’email originale.",
  "status.agent.emailSend.originalTooLong": "Non incluso. Non c’è spazio sufficiente.",
  "status.agent.questionLateSkipped": "Ho ignorato questa domanda.",
  "status.agent.channelAssignedTo": "Assegnato a {name}.",
  "status.agent.channelContinuedWith": "{name} continua il lavoro esistente.",
} as const satisfies PartialTranslation<typeof source>;
