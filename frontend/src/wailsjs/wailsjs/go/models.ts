export namespace libraryorganization {
	
	export class MoveResult {
	    sourcePath: string;
	    targetPath: string;
	
	    static createFrom(source: any = {}) {
	        return new MoveResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourcePath = source["sourcePath"];
	        this.targetPath = source["targetPath"];
	    }
	}
	export class Operation {
	    sourcePath: string;
	    temporaryPath: string;
	    targetPath: string;
	    kind: string;
	    group?: string;
	    state: string;
	    error?: string;
	    failurePhase?: string;
	    failureError?: string;
	    recoveryFailurePhase?: string;
	    recoveryFailureError?: string;
	
	    static createFrom(source: any = {}) {
	        return new Operation(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourcePath = source["sourcePath"];
	        this.temporaryPath = source["temporaryPath"];
	        this.targetPath = source["targetPath"];
	        this.kind = source["kind"];
	        this.group = source["group"];
	        this.state = source["state"];
	        this.error = source["error"];
	        this.failurePhase = source["failurePhase"];
	        this.failureError = source["failureError"];
	        this.recoveryFailurePhase = source["recoveryFailurePhase"];
	        this.recoveryFailureError = source["recoveryFailureError"];
	    }
	}
	export class Result {
	    completed: MoveResult[];
	    rolledBack: string[];
	    rollbackFailures: Operation[];
	    createdDirectories: string[];
	    removedSourceDirectories: string[];
	    sourceCleanupWarnings?: string[];
	    leftoverTemporaryPaths: string[];
	    rollbackComplete: boolean;
	    success: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new Result(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.completed = this.convertValues(source["completed"], MoveResult);
	        this.rolledBack = source["rolledBack"];
	        this.rollbackFailures = this.convertValues(source["rollbackFailures"], Operation);
	        this.createdDirectories = source["createdDirectories"];
	        this.removedSourceDirectories = source["removedSourceDirectories"];
	        this.sourceCleanupWarnings = source["sourceCleanupWarnings"];
	        this.leftoverTemporaryPaths = source["leftoverTemporaryPaths"];
	        this.rollbackComplete = source["rollbackComplete"];
	        this.success = source["success"];
	        this.message = source["message"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UndoResult {
	    restored: MoveResult[];
	    forwardRecovered: MoveResult[];
	    recoveryFailures: Operation[];
	    leftoverTemporaryPaths: string[];
	    recoveryComplete: boolean;
	    removedDirectories: string[];
	    recreatedDirectories: string[];
	    success: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new UndoResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.restored = this.convertValues(source["restored"], MoveResult);
	        this.forwardRecovered = this.convertValues(source["forwardRecovered"], MoveResult);
	        this.recoveryFailures = this.convertValues(source["recoveryFailures"], Operation);
	        this.leftoverTemporaryPaths = source["leftoverTemporaryPaths"];
	        this.recoveryComplete = source["recoveryComplete"];
	        this.removedDirectories = source["removedDirectories"];
	        this.recreatedDirectories = source["recreatedDirectories"];
	        this.success = source["success"];
	        this.message = source["message"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace libraryscan {
	
	export class Summary {
	    directoriesScanned: number;
	    videosFound: number;
	    subtitlesFound: number;
	    skippedDirectories: number;
	    linksSkipped: number;
	    warnings: string[];
	
	    static createFrom(source: any = {}) {
	        return new Summary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.directoriesScanned = source["directoriesScanned"];
	        this.videosFound = source["videosFound"];
	        this.subtitlesFound = source["subtitlesFound"];
	        this.skippedDirectories = source["skippedDirectories"];
	        this.linksSkipped = source["linksSkipped"];
	        this.warnings = source["warnings"];
	    }
	}

}

export namespace main {
	
	export class OrganizationPlanCandidate {
	    sourcePath: string;
	    targetPath: string;
	    kind?: string;
	
	    static createFrom(source: any = {}) {
	        return new OrganizationPlanCandidate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourcePath = source["sourcePath"];
	        this.targetPath = source["targetPath"];
	        this.kind = source["kind"];
	    }
	}
	export class ExecuteLibraryOrganizationRequest {
	    root: string;
	    candidates: OrganizationPlanCandidate[];
	
	    static createFrom(source: any = {}) {
	        return new ExecuteLibraryOrganizationRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.root = source["root"];
	        this.candidates = this.convertValues(source["candidates"], OrganizationPlanCandidate);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ExecuteLibraryOrganizationResponse {
	    result: libraryorganization.Result;
	    canUndo: boolean;
	    root?: string;
	    watcherWarning?: string;
	
	    static createFrom(source: any = {}) {
	        return new ExecuteLibraryOrganizationResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.result = this.convertValues(source["result"], libraryorganization.Result);
	        this.canUndo = source["canUndo"];
	        this.root = source["root"];
	        this.watcherWarning = source["watcherWarning"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SubtitleSidecar {
	    original: string;
	    newName: string;
	    fullPath: string;
	    language: string;
	    flags?: string;
	    matched: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SubtitleSidecar(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.original = source["original"];
	        this.newName = source["newName"];
	        this.fullPath = source["fullPath"];
	        this.language = source["language"];
	        this.flags = source["flags"];
	        this.matched = source["matched"];
	    }
	}
	export class FileRow {
	    original: string;
	    newName: string;
	    fullPath: string;
	    included: boolean;
	    episode: number;
	    detectedEpisode: number;
	    episodeTitle: string;
	    absoluteEpisode?: number;
	    absoluteEpisodeSource?: string;
	    detectedSeason?: number;
	    episodeEnd?: number;
	    absoluteEpisodeEnd?: number;
	    episodePart?: string;
	    releaseVersion?: number;
	    numberingKind?: string;
	    numberingConfidence?: string;
	    numberingSource?: string;
	    absoluteCandidate?: number;
	    templateYear?: string;
	    templateProvider?: string;
	    templateType?: string;
	    templateLanguage?: string;
	    subtitleSidecars?: SubtitleSidecar[];
	    subtitleOnly?: boolean;
	    subtitleLanguage?: string;
	    subtitleFlags?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileRow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.original = source["original"];
	        this.newName = source["newName"];
	        this.fullPath = source["fullPath"];
	        this.included = source["included"];
	        this.episode = source["episode"];
	        this.detectedEpisode = source["detectedEpisode"];
	        this.episodeTitle = source["episodeTitle"];
	        this.absoluteEpisode = source["absoluteEpisode"];
	        this.absoluteEpisodeSource = source["absoluteEpisodeSource"];
	        this.detectedSeason = source["detectedSeason"];
	        this.episodeEnd = source["episodeEnd"];
	        this.absoluteEpisodeEnd = source["absoluteEpisodeEnd"];
	        this.episodePart = source["episodePart"];
	        this.releaseVersion = source["releaseVersion"];
	        this.numberingKind = source["numberingKind"];
	        this.numberingConfidence = source["numberingConfidence"];
	        this.numberingSource = source["numberingSource"];
	        this.absoluteCandidate = source["absoluteCandidate"];
	        this.templateYear = source["templateYear"];
	        this.templateProvider = source["templateProvider"];
	        this.templateType = source["templateType"];
	        this.templateLanguage = source["templateLanguage"];
	        this.subtitleSidecars = this.convertValues(source["subtitleSidecars"], SubtitleSidecar);
	        this.subtitleOnly = source["subtitleOnly"];
	        this.subtitleLanguage = source["subtitleLanguage"];
	        this.subtitleFlags = source["subtitleFlags"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LibraryOrganizationUndoState {
	    available: boolean;
	    recoveryUnresolved: boolean;
	    transactionId?: string;
	    root?: string;
	
	    static createFrom(source: any = {}) {
	        return new LibraryOrganizationUndoState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.available = source["available"];
	        this.recoveryUnresolved = source["recoveryUnresolved"];
	        this.transactionId = source["transactionId"];
	        this.root = source["root"];
	    }
	}
	export class LibraryScanEvidence {
	    fullPath: string;
	    relativeDirectory?: string;
	    folderKind?: string;
	    detectedFolderSeason?: number;
	    scanWarning?: string;
	
	    static createFrom(source: any = {}) {
	        return new LibraryScanEvidence(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.fullPath = source["fullPath"];
	        this.relativeDirectory = source["relativeDirectory"];
	        this.folderKind = source["folderKind"];
	        this.detectedFolderSeason = source["detectedFolderSeason"];
	        this.scanWarning = source["scanWarning"];
	    }
	}
	export class ScanResult {
	    rows: FileRow[];
	    title: string;
	    seasons: number[];
	    selectedSeason: number;
	    watchFolder: boolean;
	    needsMetadata: boolean;
	    subtitleMatched?: number;
	    subtitleUnmatched?: number;
	
	    static createFrom(source: any = {}) {
	        return new ScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rows = this.convertValues(source["rows"], FileRow);
	        this.title = source["title"];
	        this.seasons = source["seasons"];
	        this.selectedSeason = source["selectedSeason"];
	        this.watchFolder = source["watchFolder"];
	        this.needsMetadata = source["needsMetadata"];
	        this.subtitleMatched = source["subtitleMatched"];
	        this.subtitleUnmatched = source["subtitleUnmatched"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LibraryScanPreview {
	    root: string;
	    scanResult: ScanResult;
	    summary: libraryscan.Summary;
	    evidence: LibraryScanEvidence[];
	
	    static createFrom(source: any = {}) {
	        return new LibraryScanPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.root = source["root"];
	        this.scanResult = this.convertValues(source["scanResult"], ScanResult);
	        this.summary = this.convertValues(source["summary"], libraryscan.Summary);
	        this.evidence = this.convertValues(source["evidence"], LibraryScanEvidence);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class OrganizationPlanConflict {
	    code: string;
	    sourcePath: string;
	    targetPath: string;
	    message: string;
	    suggestedTarget?: string;
	
	    static createFrom(source: any = {}) {
	        return new OrganizationPlanConflict(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.sourcePath = source["sourcePath"];
	        this.targetPath = source["targetPath"];
	        this.message = source["message"];
	        this.suggestedTarget = source["suggestedTarget"];
	    }
	}
	export class OrganizationPlanInspection {
	    root: string;
	    conflicts: OrganizationPlanConflict[];
	    safe: boolean;
	
	    static createFrom(source: any = {}) {
	        return new OrganizationPlanInspection(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.root = source["root"];
	        this.conflicts = this.convertValues(source["conflicts"], OrganizationPlanConflict);
	        this.safe = source["safe"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RenamePair {
	    old: string;
	    new: string;
	
	    static createFrom(source: any = {}) {
	        return new RenamePair(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.old = source["old"];
	        this.new = source["new"];
	    }
	}
	export class RenameResult {
	    renamed: RenamePair[];
	    skipped: string[];
	    resolvedConflicts: number;
	
	    static createFrom(source: any = {}) {
	        return new RenameResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.renamed = this.convertValues(source["renamed"], RenamePair);
	        this.skipped = source["skipped"];
	        this.resolvedConflicts = source["resolvedConflicts"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class Settings {
	    theme: string;
	    baseColor: string;
	    defaultMetadataProvider: string;
	    accent: string;
	    font: string;
	    customFont: string;
	    soundEffects: boolean;
	    updateNotifications: boolean;
	    tmdb: string;
	    tvdb: string;
	    omdb: string;
	    mal: string;
	    anidb: string;
	    anidbUsername: string;
	    rememberAniDBPassword: boolean;
	    renameConflictBehavior: string;
	    folderOrganizationEnabled: boolean;
	    folderOrganizationTemplate: string;
	
	    static createFrom(source: any = {}) {
	        return new Settings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.theme = source["theme"];
	        this.baseColor = source["baseColor"];
	        this.defaultMetadataProvider = source["defaultMetadataProvider"];
	        this.accent = source["accent"];
	        this.font = source["font"];
	        this.customFont = source["customFont"];
	        this.soundEffects = source["soundEffects"];
	        this.updateNotifications = source["updateNotifications"];
	        this.tmdb = source["tmdb"];
	        this.tvdb = source["tvdb"];
	        this.omdb = source["omdb"];
	        this.mal = source["mal"];
	        this.anidb = source["anidb"];
	        this.anidbUsername = source["anidbUsername"];
	        this.rememberAniDBPassword = source["rememberAniDBPassword"];
	        this.renameConflictBehavior = source["renameConflictBehavior"];
	        this.folderOrganizationEnabled = source["folderOrganizationEnabled"];
	        this.folderOrganizationTemplate = source["folderOrganizationTemplate"];
	    }
	}
	export class SettingsBackup {
	    version: number;
	    settings: Settings;
	    addedFonts: string[];
	    customNaming: string;
	    filenameFormat: string;
	    filenameQuotes: boolean;
	    fullMetadataTitle: boolean;
	    specialFilenameFormat?: string;
	    specialCustomNaming?: string;
	    movieFilenameFormat?: string;
	    movieCustomNaming?: string;
	
	    static createFrom(source: any = {}) {
	        return new SettingsBackup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.settings = this.convertValues(source["settings"], Settings);
	        this.addedFonts = source["addedFonts"];
	        this.customNaming = source["customNaming"];
	        this.filenameFormat = source["filenameFormat"];
	        this.filenameQuotes = source["filenameQuotes"];
	        this.fullMetadataTitle = source["fullMetadataTitle"];
	        this.specialFilenameFormat = source["specialFilenameFormat"];
	        this.specialCustomNaming = source["specialCustomNaming"];
	        this.movieFilenameFormat = source["movieFilenameFormat"];
	        this.movieCustomNaming = source["movieCustomNaming"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SettingsBackupPayload {
	    addedFonts: string[];
	    customNaming: string;
	    filenameFormat: string;
	    filenameQuotes: boolean;
	    fullMetadataTitle: boolean;
	    specialFilenameFormat: string;
	    specialCustomNaming: string;
	    movieFilenameFormat: string;
	    movieCustomNaming: string;
	
	    static createFrom(source: any = {}) {
	        return new SettingsBackupPayload(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.addedFonts = source["addedFonts"];
	        this.customNaming = source["customNaming"];
	        this.filenameFormat = source["filenameFormat"];
	        this.filenameQuotes = source["filenameQuotes"];
	        this.fullMetadataTitle = source["fullMetadataTitle"];
	        this.specialFilenameFormat = source["specialFilenameFormat"];
	        this.specialCustomNaming = source["specialCustomNaming"];
	        this.movieFilenameFormat = source["movieFilenameFormat"];
	        this.movieCustomNaming = source["movieCustomNaming"];
	    }
	}
	export class SourceStatus {
	    name: string;
	    description: string;
	    status: string;
	    message: string;
	    latencyMs: number;
	    udpStatus?: string;
	    udpMessage?: string;
	
	    static createFrom(source: any = {}) {
	        return new SourceStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.status = source["status"];
	        this.message = source["message"];
	        this.latencyMs = source["latencyMs"];
	        this.udpStatus = source["udpStatus"];
	        this.udpMessage = source["udpMessage"];
	    }
	}
	
	export class UndoLibraryOrganizationResponse {
	    result: libraryorganization.UndoResult;
	    canUndo: boolean;
	    root?: string;
	    watcherWarning?: string;
	
	    static createFrom(source: any = {}) {
	        return new UndoLibraryOrganizationResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.result = this.convertValues(source["result"], libraryorganization.UndoResult);
	        this.canUndo = source["canUndo"];
	        this.root = source["root"];
	        this.watcherWarning = source["watcherWarning"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ValidationResult {
	    ok: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new ValidationResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.message = source["message"];
	    }
	}

}

export namespace metadata {
	
	export class EpisodeGroupSummary {
	    id: string;
	    name: string;
	    description?: string;
	    type: number;
	    typeLabel: string;
	    groupCount: number;
	    episodeCount: number;
	    network?: string;
	
	    static createFrom(source: any = {}) {
	        return new EpisodeGroupSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.type = source["type"];
	        this.typeLabel = source["typeLabel"];
	        this.groupCount = source["groupCount"];
	        this.episodeCount = source["episodeCount"];
	        this.network = source["network"];
	    }
	}
	export class SeasonDetail {
	    id?: string;
	    season: number;
	    name?: string;
	    title?: string;
	    mediaType?: string;
	    episodes: number;
	    episodeCountProvisional?: boolean;
	    absoluteVerified?: boolean;
	    year?: string;
	    premiered?: string;
	    ended?: string;
	    poster?: string;
	    summary?: string;
	
	    static createFrom(source: any = {}) {
	        return new SeasonDetail(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.season = source["season"];
	        this.name = source["name"];
	        this.title = source["title"];
	        this.mediaType = source["mediaType"];
	        this.episodes = source["episodes"];
	        this.episodeCountProvisional = source["episodeCountProvisional"];
	        this.absoluteVerified = source["absoluteVerified"];
	        this.year = source["year"];
	        this.premiered = source["premiered"];
	        this.ended = source["ended"];
	        this.poster = source["poster"];
	        this.summary = source["summary"];
	    }
	}
	export class EpisodeGroupCatalog {
	    originalSeasons: SeasonDetail[];
	    originalSpecialsCount?: number;
	    groups: EpisodeGroupSummary[];
	
	    static createFrom(source: any = {}) {
	        return new EpisodeGroupCatalog(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.originalSeasons = this.convertValues(source["originalSeasons"], SeasonDetail);
	        this.originalSpecialsCount = source["originalSpecialsCount"];
	        this.groups = this.convertValues(source["groups"], EpisodeGroupSummary);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class EpisodeInfo {
	    id?: string;
	    number: number;
	    absoluteEpisode?: number;
	    originalSeason?: number;
	    originalEpisode?: number;
	    title: string;
	
	    static createFrom(source: any = {}) {
	        return new EpisodeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.number = source["number"];
	        this.absoluteEpisode = source["absoluteEpisode"];
	        this.originalSeason = source["originalSeason"];
	        this.originalEpisode = source["originalEpisode"];
	        this.title = source["title"];
	    }
	}
	export class SearchHit {
	    id: string;
	    title: string;
	    year: string;
	    provider: string;
	    poster?: string;
	    summary?: string;
	    contentType?: string;
	    mediaType?: string;
	    language?: string;
	    genres?: string[];
	    status?: string;
	    premiered?: string;
	    ended?: string;
	    seasonCount?: number;
	    episodeCount?: number;
	    runtime?: number;
	
	    static createFrom(source: any = {}) {
	        return new SearchHit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.year = source["year"];
	        this.provider = source["provider"];
	        this.poster = source["poster"];
	        this.summary = source["summary"];
	        this.contentType = source["contentType"];
	        this.mediaType = source["mediaType"];
	        this.language = source["language"];
	        this.genres = source["genres"];
	        this.status = source["status"];
	        this.premiered = source["premiered"];
	        this.ended = source["ended"];
	        this.seasonCount = source["seasonCount"];
	        this.episodeCount = source["episodeCount"];
	        this.runtime = source["runtime"];
	    }
	}
	
	export class ShowProviderSection {
	    supported: boolean;
	    provider?: string;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowProviderSection(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.supported = source["supported"];
	        this.provider = source["provider"];
	        this.note = source["note"];
	    }
	}
	export class ShowAttribution {
	    primaryProvider: string;
	    primaryId: string;
	    primaryUrl?: string;
	    seriesModel: string;
	    licenseNote?: string;
	    sections: Record<string, ShowProviderSection>;
	
	    static createFrom(source: any = {}) {
	        return new ShowAttribution(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.primaryProvider = source["primaryProvider"];
	        this.primaryId = source["primaryId"];
	        this.primaryUrl = source["primaryUrl"];
	        this.seriesModel = source["seriesModel"];
	        this.licenseNote = source["licenseNote"];
	        this.sections = this.convertValues(source["sections"], ShowProviderSection, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ShowSeasonSummary {
	    id?: string;
	    season: number;
	    name?: string;
	    episodeCount?: number;
	    episodeCountProvisional?: boolean;
	    premiereDate?: string;
	    endDate?: string;
	    poster?: string;
	    summary?: string;
	    network?: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowSeasonSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.season = source["season"];
	        this.name = source["name"];
	        this.episodeCount = source["episodeCount"];
	        this.episodeCountProvisional = source["episodeCountProvisional"];
	        this.premiereDate = source["premiereDate"];
	        this.endDate = source["endDate"];
	        this.poster = source["poster"];
	        this.summary = source["summary"];
	        this.network = source["network"];
	    }
	}
	export class ShowRecommendation {
	    id: string;
	    title: string;
	    poster?: string;
	    format?: string;
	    seasonYear?: number;
	    averageScore?: number;
	    rating: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowRecommendation(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.poster = source["poster"];
	        this.format = source["format"];
	        this.seasonYear = source["seasonYear"];
	        this.averageScore = source["averageScore"];
	        this.rating = source["rating"];
	    }
	}
	export class ShowRelated {
	    id: string;
	    title: string;
	    relation: string;
	    mediaType?: string;
	    poster?: string;
	    format?: string;
	    status?: string;
	    episodes?: number;
	    seasonYear?: number;
	    url?: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowRelated(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.relation = source["relation"];
	        this.mediaType = source["mediaType"];
	        this.poster = source["poster"];
	        this.format = source["format"];
	        this.status = source["status"];
	        this.episodes = source["episodes"];
	        this.seasonYear = source["seasonYear"];
	        this.url = source["url"];
	    }
	}
	export class ShowPerson {
	    id: string;
	    name: string;
	    nativeName?: string;
	    image?: string;
	    role?: string;
	    performerLabel?: string;
	    voiceActors: ShowPerson[];
	
	    static createFrom(source: any = {}) {
	        return new ShowPerson(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.nativeName = source["nativeName"];
	        this.image = source["image"];
	        this.role = source["role"];
	        this.performerLabel = source["performerLabel"];
	        this.voiceActors = this.convertValues(source["voiceActors"], ShowPerson);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ShowStreamingEpisode {
	    title: string;
	    thumbnail?: string;
	    url?: string;
	    site?: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowStreamingEpisode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.title = source["title"];
	        this.thumbnail = source["thumbnail"];
	        this.url = source["url"];
	        this.site = source["site"];
	    }
	}
	export class ShowNextAiring {
	    episode: number;
	    airingAt: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowNextAiring(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.episode = source["episode"];
	        this.airingAt = source["airingAt"];
	    }
	}
	export class ShowStatusBucket {
	    status: string;
	    amount: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowStatusBucket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.amount = source["amount"];
	    }
	}
	export class ShowScoreBucket {
	    score: number;
	    amount: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowScoreBucket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.score = source["score"];
	        this.amount = source["amount"];
	    }
	}
	export class ShowExternalLink {
	    site: string;
	    type?: string;
	    language?: string;
	    url: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowExternalLink(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.site = source["site"];
	        this.type = source["type"];
	        this.language = source["language"];
	        this.url = source["url"];
	    }
	}
	export class ShowRanking {
	    rank: number;
	    type: string;
	    format?: string;
	    year?: number;
	    season?: string;
	    allTime: boolean;
	    context?: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowRanking(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rank = source["rank"];
	        this.type = source["type"];
	        this.format = source["format"];
	        this.year = source["year"];
	        this.season = source["season"];
	        this.allTime = source["allTime"];
	        this.context = source["context"];
	    }
	}
	export class ShowTag {
	    name: string;
	    rank: number;
	    category?: string;
	    isSpoiler: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ShowTag(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.rank = source["rank"];
	        this.category = source["category"];
	        this.isSpoiler = source["isSpoiler"];
	    }
	}
	export class ShowDetails {
	    provider: string;
	    id: string;
	    idMal?: number;
	    title: string;
	    englishTitle?: string;
	    romajiTitle?: string;
	    nativeTitle?: string;
	    synonyms: string[];
	    description?: string;
	    background?: string;
	    poster?: string;
	    banner?: string;
	    format?: string;
	    status?: string;
	    season?: string;
	    seasonYear?: number;
	    startDate?: string;
	    endDate?: string;
	    episodes?: number;
	    duration?: number;
	    source?: string;
	    countryOfOrigin?: string;
	    isAdult?: boolean;
	    rating?: string;
	    score?: number;
	    meanScore?: number;
	    popularity?: number;
	    scoringUsers?: number;
	    favourites?: number;
	    genres: string[];
	    studios: string[];
	    producers: string[];
	    tags: ShowTag[];
	    rankings: ShowRanking[];
	    links: ShowExternalLink[];
	    trailerUrl?: string;
	    trailerThumbnail?: string;
	    scoreDistribution: ShowScoreBucket[];
	    statusDistribution: ShowStatusBucket[];
	    nextAiring?: ShowNextAiring;
	    streamingEpisodes: ShowStreamingEpisode[];
	    airingSchedule: ShowNextAiring[];
	    featuredCharacters: ShowPerson[];
	    related: ShowRelated[];
	    recommendations: ShowRecommendation[];
	    scoreScale?: number;
	    networks: string[];
	    schedule?: string;
	    externalIds?: Record<string, string>;
	    seasons: ShowSeasonSummary[];
	    specialsCount?: number;
	    episodeGroups?: EpisodeGroupSummary[];
	    attribution?: ShowAttribution;
	    url: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowDetails(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.provider = source["provider"];
	        this.id = source["id"];
	        this.idMal = source["idMal"];
	        this.title = source["title"];
	        this.englishTitle = source["englishTitle"];
	        this.romajiTitle = source["romajiTitle"];
	        this.nativeTitle = source["nativeTitle"];
	        this.synonyms = source["synonyms"];
	        this.description = source["description"];
	        this.background = source["background"];
	        this.poster = source["poster"];
	        this.banner = source["banner"];
	        this.format = source["format"];
	        this.status = source["status"];
	        this.season = source["season"];
	        this.seasonYear = source["seasonYear"];
	        this.startDate = source["startDate"];
	        this.endDate = source["endDate"];
	        this.episodes = source["episodes"];
	        this.duration = source["duration"];
	        this.source = source["source"];
	        this.countryOfOrigin = source["countryOfOrigin"];
	        this.isAdult = source["isAdult"];
	        this.rating = source["rating"];
	        this.score = source["score"];
	        this.meanScore = source["meanScore"];
	        this.popularity = source["popularity"];
	        this.scoringUsers = source["scoringUsers"];
	        this.favourites = source["favourites"];
	        this.genres = source["genres"];
	        this.studios = source["studios"];
	        this.producers = source["producers"];
	        this.tags = this.convertValues(source["tags"], ShowTag);
	        this.rankings = this.convertValues(source["rankings"], ShowRanking);
	        this.links = this.convertValues(source["links"], ShowExternalLink);
	        this.trailerUrl = source["trailerUrl"];
	        this.trailerThumbnail = source["trailerThumbnail"];
	        this.scoreDistribution = this.convertValues(source["scoreDistribution"], ShowScoreBucket);
	        this.statusDistribution = this.convertValues(source["statusDistribution"], ShowStatusBucket);
	        this.nextAiring = this.convertValues(source["nextAiring"], ShowNextAiring);
	        this.streamingEpisodes = this.convertValues(source["streamingEpisodes"], ShowStreamingEpisode);
	        this.airingSchedule = this.convertValues(source["airingSchedule"], ShowNextAiring);
	        this.featuredCharacters = this.convertValues(source["featuredCharacters"], ShowPerson);
	        this.related = this.convertValues(source["related"], ShowRelated);
	        this.recommendations = this.convertValues(source["recommendations"], ShowRecommendation);
	        this.scoreScale = source["scoreScale"];
	        this.networks = source["networks"];
	        this.schedule = source["schedule"];
	        this.externalIds = source["externalIds"];
	        this.seasons = this.convertValues(source["seasons"], ShowSeasonSummary);
	        this.specialsCount = source["specialsCount"];
	        this.episodeGroups = this.convertValues(source["episodeGroups"], EpisodeGroupSummary);
	        this.attribution = this.convertValues(source["attribution"], ShowAttribution);
	        this.url = source["url"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ShowEpisode {
	    id?: string;
	    season: number;
	    number: number;
	    originalSeason?: number;
	    originalEpisode?: number;
	    type?: string;
	    title: string;
	    summary?: string;
	    thumbnail?: string;
	    airDate?: string;
	    airingAt?: number;
	    duration?: number;
	    score?: number;
	    url?: string;
	    provider: string;
	
	    static createFrom(source: any = {}) {
	        return new ShowEpisode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.season = source["season"];
	        this.number = source["number"];
	        this.originalSeason = source["originalSeason"];
	        this.originalEpisode = source["originalEpisode"];
	        this.type = source["type"];
	        this.title = source["title"];
	        this.summary = source["summary"];
	        this.thumbnail = source["thumbnail"];
	        this.airDate = source["airDate"];
	        this.airingAt = source["airingAt"];
	        this.duration = source["duration"];
	        this.score = source["score"];
	        this.url = source["url"];
	        this.provider = source["provider"];
	    }
	}
	export class ShowEpisodeGroupSeason {
	    summary: ShowSeasonSummary;
	    episodes: ShowEpisode[];
	
	    static createFrom(source: any = {}) {
	        return new ShowEpisodeGroupSeason(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.summary = this.convertValues(source["summary"], ShowSeasonSummary);
	        this.episodes = this.convertValues(source["episodes"], ShowEpisode);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ShowEpisodeGroupDetails {
	    provider: string;
	    id: string;
	    groupId: string;
	    name: string;
	    type: number;
	    typeLabel: string;
	    seasons: ShowEpisodeGroupSeason[];
	    specials?: ShowEpisode[];
	
	    static createFrom(source: any = {}) {
	        return new ShowEpisodeGroupDetails(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.provider = source["provider"];
	        this.id = source["id"];
	        this.groupId = source["groupId"];
	        this.name = source["name"];
	        this.type = source["type"];
	        this.typeLabel = source["typeLabel"];
	        this.seasons = this.convertValues(source["seasons"], ShowEpisodeGroupSeason);
	        this.specials = this.convertValues(source["specials"], ShowEpisode);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ShowEpisodes {
	    provider: string;
	    id: string;
	    season: number;
	    episodes: ShowEpisode[];
	    page?: number;
	    hasNextPage?: boolean;
	    total?: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowEpisodes(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.provider = source["provider"];
	        this.id = source["id"];
	        this.season = source["season"];
	        this.episodes = this.convertValues(source["episodes"], ShowEpisode);
	        this.page = source["page"];
	        this.hasNextPage = source["hasNextPage"];
	        this.total = source["total"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class ShowPeople {
	    provider: string;
	    id: string;
	    kind: string;
	    people: ShowPerson[];
	    hasNextPage: boolean;
	    total?: number;
	
	    static createFrom(source: any = {}) {
	        return new ShowPeople(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.provider = source["provider"];
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.people = this.convertValues(source["people"], ShowPerson);
	        this.hasNextPage = source["hasNextPage"];
	        this.total = source["total"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	
	
	
	
	
	

}

export namespace update {
	
	export class Result {
	    currentVersion: string;
	    latestVersion: string;
	    updateAvailable: boolean;
	    releaseUrl: string;
	    releaseNotes: string;
	    publishedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new Result(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.currentVersion = source["currentVersion"];
	        this.latestVersion = source["latestVersion"];
	        this.updateAvailable = source["updateAvailable"];
	        this.releaseUrl = source["releaseUrl"];
	        this.releaseNotes = source["releaseNotes"];
	        this.publishedAt = source["publishedAt"];
	    }
	}

}

