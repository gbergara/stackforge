//! What the player and the leaders can do. Each answers in a sentence, or not at all.
use std::collections::BTreeMap;

use serde::Deserialize;

use crate::banks;
use crate::budget;
use crate::careers;
use crate::clients::{self, city_price, day_rate};
use crate::collections;
use crate::companies;
use crate::crew::is_founder;
use crate::dayjob::{self, note_private};
use crate::deals::{COLORS, check_cost, times_sales, worth};
use crate::employment;
use crate::ending;
use crate::equipment;
use crate::events;
use crate::exec;
use crate::feed::{Value, feed, msg};
use crate::funding;
use crate::hiring::{Terms, clauses, covers, fee, invoice_rate};
use crate::home;
use crate::insolvency;
use crate::jobhunt;
use crate::js::{euros, round};
use crate::json::{Json, Map, Num};
use crate::layoffs;
use crate::leadership;
use crate::leases;
use crate::leavers::{self, Why, expire_decisions, first_word, forget, record};
use crate::market::{category, going};
use crate::meeting;
use crate::money::{earn, reputation, spend};
use crate::needs::team_for;
use crate::offer_talks;
use crate::offices;
use crate::orgs;
use crate::outsourcing::{is_outsourcing, monthly_cost};
use crate::own_life::{self, BuyToLet, Move};
use crate::payreview::{self, raise};
use crate::personnel;
use crate::posting::{Post, post_job, replaced};
use crate::premises::{self, Search, Tenancy};
use crate::private_accounts;
use crate::products::{compliance, press_review, start_feature};
use crate::registration;
use crate::relocation;
use crate::research;
use crate::settings;
use crate::severance::{engaged, has_entity, office_country};
use crate::showtime;
use crate::split::all_products;
use crate::stack;
use crate::staffing;
use crate::state::{
    ActivityTarget, Allocation, ClientPolicy, CollectionsPolicy, Feature, FeedMessage, GameState,
    GameStateAutoClients, GameStateAutoClientsNeg, GameStateEorAcc, JobClauses, MaEvent, Person,
    Product, ProductPriorities, ProductStack, Sub, Team,
};
use crate::stocks;
use crate::strategist;
use crate::suits;
use crate::sunset;
use crate::tables::tables;
use crate::tax_returns;
use crate::teams;

/// What a computer services firm is worth against its sales (Damodaran, January 2026).
const SERVICES_WORTH: f64 = 1.48;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesRules {
    on: Option<bool>,
    min_day: Option<f64>,
    max_jobs: Option<f64>,
    neg: Option<GameStateAutoClientsNeg>,
}
#[derive(Clone, Deserialize)]
pub struct NewProduct {
    pub name: String,
    pub cat: String,
    pub model: String,
    pub stack: ProductStack,
    pub features: Vec<String>,
    #[serde(default)]
    pub team: String,
    pub industry: Option<String>,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Action {
    Noop,
    Price {
        id: String,
        price: f64,
        #[serde(default)]
        keep: bool,
    },
    Prices {
        to: Vec<(String, f64)>,
        #[serde(default)]
        keep: bool,
    },
    EndKept {
        id: String,
    },
    PriceAuto {
        v: bool,
    },
    Priorities {
        id: String,
        features: Option<f64>,
        bugs: Option<f64>,
        debt: Option<f64>,
        mig: Option<f64>,
        ops: Option<f64>,
    },
    AutoPick {
        id: String,
        v: bool,
    },
    ProdFocus {
        id: String,
        duty: String,
        v: f64,
    },
    Industry {
        id: String,
        industry: Option<String>,
    },
    NewProduct(NewProduct),
    Launch {
        id: String,
    },
    Night {
        id: String,
        venue: String,
        feature: String,
        demo: String,
        price: Option<f64>,
    },
    NightStep {
        id: String,
        k: String,
    },
    Meeting {
        asks: String,
        medals: String,
        food: f64,
    },
    MeetingStep {
        k: String,
    },
    Freeze {
        id: String,
        on: bool,
    },
    PostJob(Post),
    CloseJobs {
        ids: Vec<String>,
    },
    CloseStaleJobs,
    NewDutyTeam {
        name: String,
        duties: Vec<String>,
        pid: Option<String>,
    },
    TeamDuties {
        team: String,
        duties: Vec<String>,
        scope: Option<String>,
    },
    AutoClients {
        v: SalesRules,
    },
    Raise {
        id: String,
        pct: f64,
    },
    SetEng {
        id: String,
        eng: String,
        provider: Option<String>,
    },
    UpdateClauses {
        id: Option<String>,
    },
    DropPerk {
        id: String,
    },
    LeaveOffice {
        id: String,
    },
    ListForRent {
        id: String,
        ask: f64,
        #[serde(default)]
        relist: bool,
    },
    DueDiligence {
        id: String,
    },
    SellSub {
        id: String,
    },
    MergeSub {
        id: String,
    },
    TrimSub {
        id: String,
        n: f64,
    },
    BuyCompany {
        id: String,
        #[serde(default)]
        merge: bool,
    },
    SpinOut {
        team: String,
        name: String,
        place: Option<String>,
    },
    MoveTeamToSub {
        team: String,
        sub: String,
    },
    ReturnTeam {
        team: String,
    },
    DissolveSub {
        id: String,
    },
    OutSubAuto {
        id: String,
        v: bool,
    },
    ArmSet(companies::Settings),
    ArmSign {
        id: String,
        req: String,
        people: Option<Vec<String>>,
    },
    ArmDecline {
        id: String,
        req: String,
    },
    ArmSeat {
        id: String,
        deal: String,
        person: String,
        on: bool,
    },
    ArmEnd {
        id: String,
        deal: String,
    },
    Layoff {
        ids: Vec<String>,
        #[serde(default)]
        care: bool,
    },
    LayoffCancel,
    MoveEveryone {
        from: String,
        to: String,
    },
    Relocate {
        id: String,
        office: String,
        salary: f64,
    },
    RelocHold {
        id: String,
        op: String,
        office: Option<String>,
    },
    ExecFocus {
        focus: String,
    },
    ExecMeet,
    ExecReplan,
    ExecDelegate {
        v: bool,
    },
    AdvisorAdopt,
    BuyReview {
        kind: String,
    },
    AppointCso {
        id: String,
    },
    ReturnCso,
    OkrStep {
        okr: String,
        step: String,
    },
    AdvicePlay {
        key: String,
        act: Box<Action>,
    },
    Guide {
        op: String,
        goal: Option<String>,
    },
    MySeat {
        d: Option<String>,
    },
    Delegate {
        key: String,
        v: bool,
    },
    BriefJob(settings::Handover),
    PromoRounds {
        months: Vec<f64>,
    },
    FounderLead {
        v: bool,
    },
    ReadMail {
        id: String,
        #[serde(default)]
        all: bool,
    },
    PostAsks {
        team: Option<String>,
        role: Option<String>,
    },
    Interview {
        job: String,
        app: String,
    },
    HiringPref {
        cc: String,
        pref: String,
    },
    SetKit {
        cat: String,
        id: String,
        n: Option<f64>,
    },
    Ack {
        key: String,
        level: String,
    },
    MyName {
        v: String,
    },
    MySalary {
        v: f64,
    },
    Invest {
        amt: f64,
    },
    Withdraw,
    IpoEx {
        ex: String,
    },
    SetClauses {
        nc: f64,
        ip: bool,
        conf: bool,
    },
    PickFeature {
        id: String,
        feature: String,
    },
    EbPolicy {
        id: String,
        on: bool,
    },
    Slo {
        id: String,
        v: Option<f64>,
    },
    OkrMark {
        okr: String,
        step: String,
        v: bool,
    },
    ExecPick {
        ids: Vec<String>,
    },
    DeclineJob,
    NameOffice {
        id: String,
        name: String,
    },
    #[serde(rename = "makeHQ")]
    MakeHq {
        id: String,
    },
    AssignOffice {
        person: String,
        office: String,
    },
    WorkMode {
        id: String,
        mode: String,
    },
    LetGo {
        id: String,
    },
    AcceptResignation {
        id: String,
    },
    NewOrg {
        duty: String,
    },
    OrgTeam {
        org: String,
        team: String,
        on: bool,
    },
    OrgScope {
        org: String,
        scope: Json,
    },
    OrgManual {
        org: String,
        manual: bool,
    },
    OrgDirector {
        org: String,
        who: Option<String>,
    },
    OrgBalance {
        org: String,
    },
    AutoOrgs,
    DeleteOrg {
        org: String,
    },
    SplitTeam {
        id: String,
    },
    NewTeam {
        name: String,
    },
    RenameTeam {
        id: String,
        name: String,
    },
    DeleteTeam {
        id: String,
    },
    MoveMember {
        person: String,
        team: String,
    },
    TeamJobShare {
        team: String,
        v: f64,
    },
    SetAlloc {
        team: String,
        alloc: Vec<Allocation>,
    },
    TeamKeep {
        team: String,
        keep: f64,
    },
    TeamMobileOnly {
        team: String,
        on: bool,
    },
    TeamMode {
        team: String,
        manual: bool,
    },
    TeamFocus {
        team: String,
        clients: bool,
    },
    AssignContract {
        id: String,
        team: String,
        share: f64,
    },
    ClientPolicy {
        v: ClientPolicy,
    },
    PayReview {
        budget: f64,
    },
    ApproveHeadcount {
        role: String,
        team: String,
        lvl: f64,
    },
    KeepAcquired {
        id: String,
    },
    Speed {
        v: f64,
    },
    Sched {
        days: Option<String>,
        hours: Option<f64>,
        ffw: Option<bool>,
    },
    BankAuto,
    Bank,
    DismissExit {
        id: String,
    },
    SideShare {
        v: f64,
    },
    Pass {
        job: String,
        app: String,
    },
    CloseJob {
        id: String,
    },
    DismissInbound {
        id: String,
    },
    Train {
        id: String,
        kind: String,
        sk: f64,
        tech: Option<String>,
    },
    Mentor {
        id: String,
        mentor: String,
    },
    KeepIntern {
        id: String,
        salary: f64,
    },
    InterviewInbound {
        id: String,
    },
    ApplyRaises {
        rows: Vec<personnel::Raise>,
        budget: f64,
    },
    MyVacation {
        days: f64,
    },
    Closure {
        from: f64,
        days: f64,
    },
    CloseDupJobs,
    CreateTeamFor {
        name: String,
        #[serde(default)]
        people: Vec<String>,
        from: String,
        duty: Option<String>,
    },
    ReplaceNotice {
        id: String,
        team: Option<String>,
    },
    Vacation {
        id: String,
        choice: String,
    },
    Poach {
        id: String,
        sal: f64,
    },
    Promote {
        id: String,
        track: Option<String>,
        salary: Option<f64>,
    },
    ToManagement {
        id: String,
    },
    RefusePromo {
        id: String,
    },
    Retain {
        id: String,
        pct: f64,
    },
    AskBack {
        id: String,
    },
    Research {
        id: Option<String>,
    },
    RdQueue {
        id: String,
        op: String,
    },
    RdSettings {
        auto: Option<bool>,
        time: Option<f64>,
    },
    SetRd {
        id: String,
        on: bool,
    },
    OpenEntity {
        cc: String,
    },
    CloseEntity {
        cc: String,
    },
    EorPlan {
        id: String,
        plan: String,
    },
    SetCman {
        id: String,
        provider: Option<String>,
    },
    RenewFreelance {
        id: String,
    },
    Hire {
        job: String,
        app: String,
        #[serde(flatten)]
        terms: Terms,
    },
    HireInbound {
        id: String,
        team: String,
        #[serde(flatten)]
        terms: Terms,
    },
    LeaseOffice {
        id: String,
        desks: Option<f64>,
    },
    BuyOffice {
        id: String,
        down: Option<f64>,
        years: Option<f64>,
    },
    SetDesks {
        id: String,
        n: f64,
    },
    AskExtension {
        id: String,
        days: f64,
    },
    Renovate {
        id: String,
        k: String,
    },
    Sublet {
        #[serde(flatten)]
        deal: Tenancy,
    },
    EndSublet {
        id: String,
    },
    LetOffice {
        id: String,
        who: String,
        rent: f64,
        years: f64,
        kind: Option<String>,
    },
    PayOfficeLoan {
        office: String,
        amt: Option<f64>,
        mode: Option<String>,
    },
    Cowork,
    Office,
    HomeBrief {
        #[serde(flatten)]
        b: Search,
    },
    OfficeBrief {
        #[serde(flatten)]
        b: Search,
    },
    CancelBrief {
        id: String,
    },
    LookHomes {
        city: String,
    },
    BrowseListings {
        cc: String,
        city: Option<String>,
        kind: Option<String>,
    },
    MoveHome {
        #[serde(flatten)]
        m: Move,
    },
    BuyToLet {
        #[serde(flatten)]
        b: BuyToLet,
    },
    MoveIntoProp {
        id: String,
    },
    SellLet {
        id: String,
    },
    LetProp {
        id: String,
    },
    StopLetting {
        id: String,
    },
    EndLeaseEarly {
        id: String,
    },
    PayPropLoan {
        id: String,
        amt: Option<f64>,
        mode: Option<String>,
    },
    PayMortgage {
        amt: Option<f64>,
        mode: Option<String>,
    },
    BuyCar {
        id: String,
    },
    SellCar,
    ApplyResidence {
        cc: String,
        route: String,
    },
    ApplyBuyPermit {
        cc: String,
    },
    Register {
        name: String,
        form: String,
        cc: Option<String>,
    },
    CancelRegister,
    ApplyEres,
    PickBank {
        who: String,
        id: String,
    },
    PickGestor {
        id: String,
    },
    Suit {
        id: String,
        a: String,
    },
    JoinDiia,
    AccreditIT,
    IpClaim {
        name: String,
        amt: f64,
        fight: bool,
    },
    ExploreSale,
    EndGame {
        k: String,
    },
    TakeOffer {
        id: String,
        team: String,
        share: f64,
    },
    Negotiate {
        id: String,
        kind: offer_talks::Ask,
    },
    Prospect,
    Court {
        name: String,
    },
    SalesNegotiate {
        id: String,
        team: Option<String>,
    },
    RemindInvoice {
        id: String,
    },
    CollectionsPolicy {
        v: CollectionsPolicy,
    },
    Chase {
        id: String,
        stage: collections::Stage,
    },
    Clause {
        id: String,
        kind: offer_talks::Clause,
    },
    AcceptJob,
    CounterJob,
    QuitJob,
    Resign,
    WithdrawNotice,
    LeaveNow,
    ApplyJob {
        id: String,
    },
    AskPromotion,
    Family {
        a: home::Choice,
    },
    AgentSearch {
        cc: String,
        city: Option<String>,
        kind: Option<String>,
    },
    OpenAcct {
        bank: String,
        cc: Option<String>,
    },
    CloseAcct {
        id: String,
    },
    Transfer {
        from: String,
        to: String,
        amt: f64,
    },
    SetRoute {
        what: String,
        id: String,
    },
    ApplyLoan {
        lid: String,
        amt: f64,
        term: f64,
    },
    RepayLoan {
        id: String,
    },
    Pitch,
    TermSheet {
        a: String,
    },
    SellShares {
        pct: f64,
    },
    Buyback {
        amt: f64,
    },
    Offering {
        amt: f64,
    },
    Dividend {
        v: f64,
    },
    InvestIndex {
        ex: String,
        amt: f64,
    },
    SetBudget {
        lines: Map<Num>,
        by: Option<String>,
    },
    BudgetLine {
        k: String,
        v: f64,
    },
    BuyUsed {
        id: String,
        who: Option<String>,
    },
    AssignSpare {
        id: String,
        who: String,
    },
    SellSpare {
        id: String,
    },
    BuyGear {
        who: String,
        id: String,
        n: Option<f64>,
    },
    BuyPerk {
        id: String,
    },
    SellProduct {
        id: String,
    },
    ShutDown {
        id: String,
    },
    AcceptSale {
        id: String,
        price: f64,
    },
    Migrate {
        id: String,
        g: String,
        to: String,
    },
    CancelMigration {
        id: String,
    },
    SunsetLegacy {
        id: String,
    },
    HoldEvent {
        k: String,
        team: Option<String>,
    },
    Resolve {
        feed: String,
        choice: usize,
    },
}
pub type Reply = Option<FeedMessage>;

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn product(s: &GameState, id: &str) -> Option<usize> {
    s.products.iter().position(|p| p.id == id)
}

/// Does something. Before you register a company, work costs come out of your own account.
pub fn act(s: &mut GameState, a: Action) -> Reply {
    s.stmt_from.get_or_insert(s.day);
    let label = label(&a);
    let before = *s.savings;
    let old = std::mem::take(&mut s.ptx);
    let last = old.last().map(|x| (x.day, x.amt));
    let reply = lend(s, a, last);
    let lines = s.ptx.iter().filter(|x| x.dd.is_none_or(|d| *d == 0.0));
    let lines = lines.fold(0.0, |a, x| a + *x.amt);
    let new = std::mem::replace(&mut s.ptx, old);
    s.ptx.extend(new);
    crate::dayjob::trim(&mut s.ptx);
    let gap = *s.savings - before - lines;
    settle(s, gap, label);
    reply
}
/// What an action's movement is called on your statement, when it writes no line of its own.
fn label(a: &Action) -> &'static str {
    match a {
        Action::Train { .. } => "Training",
        Action::MoveHome { .. } | Action::MoveIntoProp { .. } => "Moving home",
        Action::BuyCar { .. } => "Car purchase",
        Action::SellCar => "Car sale",
        Action::PayMortgage { .. } => "Mortgage payment",
        Action::BuyToLet { .. } => "Property purchase",
        Action::SellLet { .. } => "Property sale",
        Action::PayPropLoan { .. } => "Property loan payment",
        Action::EndLeaseEarly { .. } => "Paid a tenant to leave",
        Action::Invest { .. } => "Transfer to your company",
        Action::Withdraw => "Transfer from your company",
        _ => "Other movements",
    }
}
/// What touches your own money, not the company's.
fn is_personal(a: &Action) -> bool {
    matches!(
        a,
        Action::Guide { .. }
            | Action::HomeBrief { .. }
            | Action::CancelBrief { .. }
            | Action::LookHomes { .. }
            | Action::BuyToLet { .. }
            | Action::SellLet { .. }
            | Action::LetProp { .. }
            | Action::StopLetting { .. }
            | Action::PayPropLoan { .. }
            | Action::EndLeaseEarly { .. }
            | Action::MoveIntoProp { .. }
            | Action::MoveHome { .. }
            | Action::ApplyResidence { .. }
            | Action::ApplyBuyPermit { .. }
            | Action::PayMortgage { .. }
            | Action::BuyCar { .. }
            | Action::SellCar
            | Action::Invest { .. }
            | Action::Withdraw
            | Action::MySalary { .. }
            | Action::ApplyEres
            | Action::PickBank { .. }
            | Action::OpenAcct { .. }
            | Action::CloseAcct { .. }
            | Action::Transfer { .. }
            | Action::SetRoute { .. }
            | Action::InvestIndex { .. }
            | Action::SellShares { .. }
            // [#385] these only run another action, which borrows from your account itself
            | Action::Resolve { .. }
            | Action::AdvicePlay { .. }
    )
}
fn lend(s: &mut GameState, a: Action, last: Option<(Num, Num)>) -> Reply {
    // a founder's own training charges savings; the staff's goes through the work account
    let mine = |id: &String| s.founder().is_some_and(|i| s.people[i].id == *id);
    let own = is_personal(&a) || matches!(&a, Action::Train { id, .. } if mine(id));
    if s.company.is_some() || own {
        return run(s, a);
    }
    let (before, lines) = (*s.savings, s.ledger.len());
    *s.cash += before;
    s.savings = Num(0.0);
    let reply = run(s, a);
    *s.savings += *s.cash;
    s.cash = Num(0.0);
    let d = round(*s.savings - before);
    let last = s.ptx.last().map(|x| (x.day, x.amt)).or(last);
    let shown = last.is_some_and(|x| x.0 == s.day && *x.1 == d);
    let last = s.ledger.last().filter(|_| s.ledger.len() > lines && !shown);
    if let Some(x) = last.filter(|_| d != 0.0) {
        let note = if x.note.is_empty() {
            x.cat.split('|').nth(1).unwrap_or_default().to_owned()
        } else {
            x.note.clone()
        };
        note_private(s, d, note);
    }
    reply
}
/// What changed your account and has no line of its own.
pub fn settle(s: &mut GameState, gap: f64, label: &str) {
    if gap.abs() < 0.005 {
        return;
    }
    if gap.abs() >= 0.5 {
        let amount = round(gap * 100.0) / 100.0;
        *s.savings += amount - gap;
        note_private(s, amount, label.into());
        return;
    }
    // too small for a line: it waits for the month's
    *s.savings -= gap;
    crate::dayjob::pending(s, "other", gap);
}

fn run(s: &mut GameState, a: Action) -> Reply {
    match a {
        Action::Noop => None,
        Action::ApplyLoan { lid, amt, term } => banks::apply(s, &lid, amt, term),
        Action::RepayLoan { id } => banks::repay(s, &id),
        Action::Pitch => funding::pitch(s),
        Action::TermSheet { a } => funding::answer_terms(s, &a),
        Action::SellShares { pct } => stocks::sell_mine(s, pct),
        Action::Buyback { amt } => stocks::buy_back(s, amt),
        Action::Offering { amt } => stocks::offering(s, amt),
        Action::Dividend { v } => stocks::dividend(s, v),
        Action::InvestIndex { ex, amt } => stocks::invest_index(s, &ex, amt),
        Action::SetBudget { lines, by } => budget::set(s, lines, by),
        Action::BudgetLine { k, v } => budget::set_line(s, &k, v),
        Action::BuyUsed { id, who } => {
            equipment::buy_used(s, who.as_deref().unwrap_or_default(), &id)
        }
        Action::AssignSpare { id, who } => equipment::spare(s, &id, Some(&who)),
        Action::SellSpare { id } => equipment::spare(s, &id, None),
        Action::BuyGear { who, id, n } => equipment::buy(s, &who, &id, n.unwrap_or(1.0)),
        Action::BuyPerk { id } => equipment::buy_perk(s, &id),
        Action::SellProduct { id } => sunset::sell(s, &id),
        Action::ShutDown { id } => sunset::shut_down(s, &id),
        Action::AcceptSale { id, price } => sunset::accept(s, &id, price),
        Action::Migrate { id, g, to } => stack::migrate(s, &id, &g, &to),
        Action::CancelMigration { id } => stack::abandon(s, &id),
        Action::SunsetLegacy { id } => stack::end_old_version(s, &id),
        Action::HoldEvent { k, team } => events::hold(s, &k, team.as_deref()),
        Action::Resolve { feed, choice } => leavers::resolve(s, &feed, choice),
        Action::Register { name, form, cc } => registration::start(s, &name, &form, cc.as_deref()),
        Action::CancelRegister => registration::cancel(s),
        Action::ApplyEres => registration::apply_eresidency(s),
        Action::PickBank { who, id } => private_accounts::pick_bank(s, who == "me", &id),
        Action::PickGestor { id } => tax_returns::pick_accountant(s, &id),
        Action::Suit { id, a } => suits::answer(s, &id, a == "settle"),
        Action::JoinDiia => registration::join_diia(s),
        Action::AccreditIT => registration::accredit(s),
        Action::IpClaim { name, amt, fight } => suits::code_claim(s, &name, amt, fight),
        Action::ExploreSale => ending::look_for_buyers(s),
        Action::EndGame { k } => ending::end(s, &k),
        Action::TakeOffer { id, team, share } => {
            let office = teams::office(s, &team);
            if office.is_some() {
                return office;
            }
            if no_computer(s) {
                return Some(msg(
                    "You need a computer to do the work: {{path}} (second-hand is fine).",
                    &[("path", msg(equipment_path(s), &[]).into())],
                ));
            }
            offer_talks::sign(s, &id, &team, share)
        }
        Action::Negotiate { id, kind } => offer_talks::negotiate(s, &id, kind),
        Action::Prospect => offer_talks::prospect(s),
        Action::Court { name } => offer_talks::court(s, &name),
        Action::SalesNegotiate { id, team } => offer_talks::by_seller(s, &id, team.as_deref()),
        Action::RemindInvoice { id } => collections::remind_now(s, &id),
        Action::CollectionsPolicy { v } => collections::set_policy(s, v),
        Action::Chase { id, stage } => collections::chase_now(s, &id, stage),
        Action::Clause { id, kind } => offer_talks::clause(s, &id, kind),
        Action::AcceptJob => dayjob::accept(s),
        Action::CounterJob => dayjob::counter(s),
        Action::QuitJob => {
            dayjob::quit(s);
            None
        }
        Action::Resign => dayjob::resign(s),
        Action::WithdrawNotice => dayjob::stay(s),
        Action::LeaveNow => dayjob::leave_now(s),
        Action::ApplyJob { id } => jobhunt::apply(s, &id),
        Action::AskPromotion => jobhunt::ask_promotion(s),
        Action::Family { a } => home::decide(s, a),
        Action::AgentSearch { cc, city, kind } => {
            offices::agent_search(s, &cc, city.as_deref(), kind.as_deref())
        }
        Action::OpenAcct { bank, cc } => private_accounts::open(s, &bank, cc.as_deref()),
        Action::CloseAcct { id } => private_accounts::close(s, &id),
        Action::Transfer { from, to, amt } => private_accounts::transfer(s, &from, &to, amt),
        Action::SetRoute { what, id } => private_accounts::route(s, &what, &id),
        Action::Price { id, price, keep } => {
            let at = product(s, &id)?;
            s.products[at].set_price(price, keep);
            None
        }
        Action::EndKept { id } => {
            let at = product(s, &id)?;
            s.products[at].end_kept();
            None
        }
        Action::PriceAuto { v } => {
            s.price_auto = v.then_some(true);
            None
        }
        Action::Prices { to, keep } => {
            for (id, price) in to {
                if let Some(at) = product(s, &id) {
                    s.products[at].set_price(price, keep);
                }
            }
            None
        }
        Action::Priorities {
            id,
            features,
            bugs,
            debt,
            mig,
            ops,
        } => {
            let p = &mut product(s, &id).map(|i| &mut s.products[i])?.priorities;
            p.features = features.map_or(p.features, Num);
            p.bugs = bugs.map_or(p.bugs, Num);
            p.debt = debt.map_or(p.debt, Num);
            p.mig = mig.map(Num).or(p.mig);
            p.ops = ops.map(Num).or(p.ops);
            None
        }
        Action::AutoPick { id, v } => {
            let at = product(s, &id)?;
            s.products[at].auto_pick = v;
            None
        }
        Action::ProdFocus { id, duty, v } => focus(s, &id, &duty, v),
        Action::Industry { id, industry } => sell_to(s, &id, industry),
        Action::NewProduct(p) => new_product(s, p),
        Action::Launch { id } => launch(s, &id),
        Action::Night {
            id,
            venue,
            feature,
            demo,
            price,
        } => showtime::begin(s, &id, &venue, &feature, &demo, price),
        Action::NightStep { id, k } => showtime::step(s, &id, &k),
        Action::Meeting { asks, medals, food } => meeting::begin(s, &asks, &medals, food),
        Action::MeetingStep { k } => meeting::step(s, &k),
        Action::Freeze { id, on } => freeze(s, &id, on),
        Action::PostJob(p) => open_job(s, p),
        Action::CloseJobs { ids } => {
            let before = s.jobs.len();
            s.jobs.retain(|j| !ids.contains(&j.id));
            let n = (before - s.jobs.len()) as f64;
            (n > 0.0).then(|| closed("Closed {{n}} open post{{v1}}.", "n", n))
        }
        Action::CloseStaleJobs => close_stale(s),
        Action::NewDutyTeam { name, duties, pid } => {
            teams::new_team(s, &name, &duties, pid.as_deref());
            None
        }
        Action::TeamDuties {
            team,
            duties,
            scope,
        } => teams::set_duties(s, &team, &duties, scope.as_deref()),
        Action::AutoClients { v } => autopilot(s, v),
        Action::Raise { id, pct } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            if is_founder(&s.people[i]) || !pct.is_finite() || pct <= 0.0 {
                return None;
            }
            raise(s, i, pct);
            let p = &s.people[i];
            Some(msg(
                "New salary for {{name}}: {{v0}}/month",
                &[
                    ("name", p.name.clone().into()),
                    ("v0", euros(*p.salary).into()),
                ],
            ))
        }
        Action::SetEng { id, eng, provider } => engage(s, &id, &eng, provider.as_deref()),
        Action::UpdateClauses { id } => update_clauses(s, id.as_deref()),
        Action::DropPerk { id } => {
            if !s.perks.contains(&id) {
                return None;
            }
            s.perks.retain(|x| *x != id);
            for p in &mut s.people {
                p.morale = Num((*p.morale - 2.0).max(0.0));
            }
            say("Perk dropped.")
        }
        Action::LeaveOffice { id } => leases::leave(s, &id),
        Action::ListForRent { id, ask, relist } if relist => leases::relist(s, &id, ask),
        Action::ListForRent { id, ask, .. } => leases::list(s, &id, ask),
        Action::DueDiligence { id } => due_diligence(s, &id),
        Action::SellSub { id } => sell_sub(s, &id),
        Action::MergeSub { id } => companies::merge(s, &id),
        Action::TrimSub { id, n } => companies::trim(s, &id, n),
        Action::BuyCompany { id, merge } => companies::buy(s, &id, merge),
        Action::SpinOut { team, name, place } => {
            companies::spin_out(s, &team, &name, place.as_deref())
        }
        Action::MoveTeamToSub { team, sub } => companies::move_team(s, &team, &sub),
        Action::ReturnTeam { team } => companies::return_team(s, &team),
        Action::DissolveSub { id } => companies::dissolve(s, &id),
        Action::OutSubAuto { id, v } => companies::auto(s, &id, v),
        Action::ArmSet(v) => companies::set(s, v),
        Action::ArmSign { id, req, people } => staffing::sign(s, &id, &req, people.as_deref()),
        Action::ArmDecline { id, req } => staffing::decline(s, &id, &req),
        Action::ArmSeat {
            id,
            deal,
            person,
            on,
        } => staffing::seat(s, &id, &deal, &person, on),
        Action::ArmEnd { id, deal } => staffing::end(s, &id, &deal),
        Action::Layoff { ids, care } => layoffs::announce(s, &ids, care),
        Action::LayoffCancel => layoffs::call_off(s),
        Action::MoveEveryone { from, to } => relocation::everyone(s, &from, &to),
        Action::Relocate { id, office, salary } => relocation::relocate(s, &id, &office, salary),
        Action::RelocHold { id, op, office } => relocation::settle(s, &id, &op, office.as_deref()),
        Action::ExecFocus { focus } => exec::focus(s, &focus),
        Action::ExecMeet => exec::meet(s),
        Action::ExecReplan => exec::replan(s),
        Action::ExecDelegate { v } => exec::delegate(s, v),
        Action::AdvisorAdopt => exec::adopt(s),
        Action::BuyReview { kind } => strategist::buy_review(s, &kind),
        Action::AppointCso { id } => strategist::appoint(s, &id),
        Action::ReturnCso => strategist::go_back(s),
        Action::OkrStep { okr, step } => exec::do_step(s, &okr, &step),
        Action::AdvicePlay { key, act } => exec::follow_advice(s, &key, *act),
        Action::LeaseOffice { id, desks } => premises::close_deal(s, &id, false, desks, None, None),
        Action::BuyOffice { id, down, years } => {
            premises::close_deal(s, &id, true, None, down, years)
        }
        Action::SetDesks { id, n } => premises::set_desks(s, &id, n),
        Action::AskExtension { id, days } => premises::more_time(s, &id, days),
        Action::Renovate { id, k } => premises::renovate(s, &id, &k),
        Action::Sublet { deal } => premises::sublet(s, deal),
        Action::EndSublet { id } => premises::end_sublet(s, &id),
        Action::LetOffice {
            id,
            who,
            rent,
            years,
            kind,
        } => premises::let_whole(s, &id, who, rent, years, kind),
        Action::PayOfficeLoan { office, amt, mode } => {
            premises::pay_loan(s, &office, amt, mode.as_deref())
        }
        Action::Cowork => premises::cowork(s),
        Action::Office => premises::own_office(s),
        Action::HomeBrief { b } => premises::search(s, true, b),
        Action::OfficeBrief { b } => premises::search(s, false, b),
        Action::CancelBrief { id } => premises::cancel_search(s, &id),
        Action::LookHomes { city } => premises::look_homes(s, &city),
        Action::BrowseListings { cc, city, kind } => {
            premises::browse(s, &cc, city.as_deref(), kind.as_deref())
        }
        Action::MoveHome { m } => own_life::move_home(s, m),
        Action::BuyToLet { b } => own_life::buy_to_let(s, b),
        Action::MoveIntoProp { id } => own_life::move_into(s, &id),
        Action::SellLet { id } => own_life::sell_let(s, &id),
        Action::LetProp { id } => own_life::let_out(s, &id),
        Action::StopLetting { id } => own_life::stop_letting(s, &id),
        Action::EndLeaseEarly { id } => own_life::end_lease(s, &id),
        Action::PayPropLoan { id, amt, mode } => {
            own_life::pay_let_loan(s, &id, amt, mode.as_deref())
        }
        Action::PayMortgage { amt, mode } => own_life::pay_mortgage(s, amt, mode.as_deref()),
        Action::BuyCar { id } => own_life::buy_car(s, &id),
        Action::SellCar => own_life::sell_car(s),
        Action::ApplyResidence { cc, route } => own_life::apply_residence(s, &cc, &route),
        Action::ApplyBuyPermit { cc } => own_life::apply_to_buy(s, &cc),
        Action::Train { id, kind, sk, tech } => personnel::train(s, &id, &kind, sk, tech),
        Action::Mentor { id, mentor } => personnel::mentor(s, &id, &mentor),
        Action::KeepIntern { id, salary } => personnel::keep_intern(s, &id, salary),
        Action::InterviewInbound { id } => personnel::interview_visitor(s, &id),
        Action::ApplyRaises { rows, budget } => personnel::raises(s, &rows, budget),
        Action::MyVacation { days } => personnel::my_holiday(s, days),
        Action::Closure { from, days } => personnel::closure(s, from, days),
        Action::CloseDupJobs => personnel::close_duplicates(s),
        Action::CreateTeamFor {
            name,
            people,
            from,
            duty,
        } => personnel::team_for(s, name, people, &from, duty),
        Action::ReplaceNotice { id, team } => personnel::replace(s, &id, team.as_deref()),
        Action::Vacation { id, choice } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            crate::vacations::answer(s, i, &choice)
        }
        Action::Poach { id, sal } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            crate::poach::answer(s, i, sal)
        }
        Action::Promote { id, track, salary } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            careers::promote_as(s, i, track, salary)
        }
        Action::ToManagement { id } => {
            let Some(i) = s.people.iter().position(|p| p.id == id) else {
                return careers::cant_lead();
            };
            careers::to_management(s, i)
        }
        Action::RefusePromo { id } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            if !careers::eligible(&s.people[i]) {
                return None;
            }
            careers::refuse_promotion(s, i);
            Some(msg(
                "{{v0}} is disappointed.",
                &[("v0", first_word(&s.people[i].name).into())],
            ))
        }
        Action::Retain { id, pct } => {
            let i = s.people.iter().position(|p| p.id == id)?;
            s.people[i].notice.filter(|d| **d != 0.0)?;
            Some(careers::retain(s, i, pct))
        }
        Action::AskBack { id } => crate::visits::ask_back(s, &id),
        Action::Research { id } => research::study_now(s, id.as_deref()),
        Action::RdQueue { id, op } => research::queue(s, &id, &op),
        Action::RdSettings { auto, time } => research::settings(s, auto, time),
        Action::SetRd { id, on } => research::full_time(s, &id, on),
        Action::OpenEntity { cc } => employment::start_entity(s, &cc),
        Action::CloseEntity { cc } => employment::close_entity(s, &cc),
        Action::EorPlan { id, plan } => employment::provider_plan(s, &id, &plan),
        Action::SetCman { id, provider } => employment::contract_through(s, &id, provider),
        Action::RenewFreelance { id } => employment::renew(s, &id),
        Action::Hire { job, app, terms } => crate::hiring::offer_as(s, &job, &app, terms).err(),
        Action::HireInbound { id, team, terms } => crate::hiring::take_in(s, &id, team, terms),
        Action::Guide { op, goal } => settings::guide(s, &op, goal),
        Action::MySeat { d } => settings::my_seat(s, d),
        Action::Delegate { key, v } => settings::delegate(s, &key, v),
        Action::BriefJob(o) => settings::hand_over(s, o),
        Action::PromoRounds { months } => settings::promotion_rounds(s, months),
        Action::FounderLead { v } => settings::lead_yourself(s, v),
        Action::ReadMail { id, all } => settings::read_mail(s, &id, all),
        Action::PostAsks { team, role } => settings::post_asks(s, team.as_deref(), role.as_deref()),
        Action::Interview { job, app } => settings::interview(s, &job, &app),
        Action::HiringPref { cc, pref } => settings::hiring_country(s, cc, &pref),
        Action::SetKit { cat, id, n } => settings::kit(s, &cat, id, n),
        Action::Ack { key, level } => settings::acknowledge(s, key, level),
        Action::MyName { v } => settings::my_name(s, &v),
        Action::MySalary { v } => settings::my_salary(s, v),
        Action::Invest { amt } => settings::invest(s, amt),
        Action::Withdraw => settings::withdraw(s),
        Action::IpoEx { ex } => settings::listing_exchange(s, &ex),
        Action::SetClauses { nc, ip, conf } => settings::set_clauses(s, nc, ip, conf),
        Action::PickFeature { id, feature } => settings::next_feature(s, &id, &feature),
        Action::EbPolicy { id, on } => settings::error_budget(s, &id, on),
        Action::Slo { id, v } => settings::promise_uptime(s, &id, v),
        Action::OkrMark { okr, step, v } => settings::mark_step(s, &okr, &step, v),
        Action::ExecPick { ids } => exec::pick(s, &ids),
        Action::DeclineJob => settings::decline_job(s),
        Action::NameOffice { id, name } => settings::name_office(s, &id, &name),
        Action::MakeHq { id } => settings::headquarters(s, &id),
        Action::AssignOffice { person, office } => settings::assign_office(s, &person, &office),
        Action::WorkMode { id, mode } => settings::work_mode(s, &id, &mode),
        Action::LetGo { id } => leavers::let_go(s, &id),
        Action::AcceptResignation { id } => leavers::depart(s, &id, "resigned"),
        Action::NewOrg { duty } => orgs::create(s, &duty),
        Action::OrgTeam { org, team, on } => orgs::put(s, &org, &team, on),
        Action::OrgScope { org, scope } => orgs::set_scope(s, &org, scope),
        Action::OrgManual { org, manual } => orgs::set_manual(s, &org, manual),
        Action::OrgDirector { org, who } => orgs::set_director(s, &org, who),
        Action::OrgBalance { org } => orgs::balance(s, &org),
        Action::AutoOrgs => orgs::set_up(s),
        Action::DeleteOrg { org } => orgs::delete(s, &org),
        Action::SplitTeam { id } => teams::split(s, &id),
        Action::NewTeam { name } => teams::create(s, &name),
        Action::RenameTeam { id, name } => teams::rename(s, &id, &name),
        Action::DeleteTeam { id } => teams::delete(s, &id),
        Action::MoveMember { person, team } => teams::move_member(s, &person, &team),
        Action::TeamJobShare { team, v } => teams::job_share(s, &team, v),
        Action::SetAlloc { team, alloc } => teams::set_work(s, &team, alloc),
        Action::TeamKeep { team, keep } => teams::keep(s, &team, keep),
        Action::TeamMobileOnly { team, on } => teams::mobile_only(s, &team, on),
        Action::TeamMode { team, manual } => teams::by_hand(s, &team, manual),
        Action::TeamFocus { team, clients } => teams::set_focus(s, &team, clients),
        Action::AssignContract { id, team, share } => teams::assign_job(s, &id, &team, share),
        Action::ClientPolicy { v } => clients::set_policy(s, v),
        Action::PayReview { budget } => Some(payreview::apply(s, budget)),
        Action::ApproveHeadcount { role, team, lvl } => {
            Some(leadership::approve(s, &role, &team, lvl))
        }
        Action::KeepAcquired { id } => {
            let p = s.people.iter_mut().find(|p| p.id == id)?;
            p.acq_kept = Some(true);
            None
        }
        Action::Speed { v } => {
            s.speed = Num(v);
            None
        }
        Action::Sched { days, hours, ffw } => {
            let to = &mut s.sched;
            if let Some(v) = days {
                to.days = v;
            }
            to.hours = hours.map_or(to.hours, Num);
            to.ffw = ffw.unwrap_or(to.ffw);
            None
        }
        Action::BankAuto => {
            s.bfin = Some(true);
            say("Finance runs the business banking again.")
        }
        Action::Bank => {
            if s.company.is_none() {
                return say("Register a business first.");
            }
            if s.bank {
                return say("The business already has a bank account.");
            }
            s.bank = true;
            say(
                "Business bank account opened. You can now take work from larger clients and hire people.",
            )
        }
        Action::DismissExit { id } => {
            replaced(s, &id);
            None
        }
        Action::SideShare { v } => {
            s.employment.as_mut()?.side_share = Num(v.clamp(0.0, 0.5));
            None
        }
        Action::Pass { job, app } => {
            let j = s.jobs.iter_mut().find(|j| j.id == job)?;
            j.apps.retain(|a| a.id != app);
            None
        }
        Action::CloseJob { id } => {
            s.jobs.retain(|j| j.id != id);
            say("Position closed.")
        }
        Action::DismissInbound { id } => {
            s.inbound.retain(|x| x.id != id);
            None
        }
    }
}
fn closed(key: &str, name: &str, n: f64) -> FeedMessage {
    let more = if n == 1.0 { "" } else { "s" };
    msg(key, &[(name, n.into()), ("v1", more.into())])
}

/// [M120] How much a kind of work on a product matters; organizations share out their teams again.
fn focus(s: &mut GameState, id: &str, duty: &str, v: f64) -> Reply {
    let at = product(s, id)?;
    let f = s.products[at].focus.get_or_insert_default();
    let part = match duty {
        "build" => &mut f.build,
        "support" => &mut f.support,
        "marketing" => &mut f.marketing,
        "sales" => &mut f.sales,
        _ => return None,
    };
    *part = Some(Num(v));
    if let Some(mut all) = s.orgs.take() {
        for o in &mut all {
            orgs::apply(s, o);
        }
        s.orgs = Some(all);
    }
    None
}
fn sell_to(s: &mut GameState, id: &str, industry: Option<String>) -> Reply {
    let at = product(s, id)?;
    let p = &mut s.products[at];
    if !category(&p.cat).b2b {
        return say("Only business products are built for one industry.");
    }
    p.industry = industry.filter(|i| !i.is_empty());
    if p.industry.is_some() {
        compliance(s, at);
    }
    None
}

/// Whether nobody has anything to work on.
pub fn equipment_path(s: &GameState) -> &'static str {
    if s.company.is_some() {
        "Company → Equipment"
    } else {
        "Personal → Equipment"
    }
}
pub fn no_computer(s: &GameState) -> bool {
    s.people.iter().all(|p| p.gear.pc == "nopc")
}
fn new_product(s: &mut GameState, o: NewProduct) -> Reply {
    let office = teams::office(s, &o.team);
    if office.is_some() {
        return office;
    }
    if no_computer(s) {
        let path = equipment_path(s);
        return Some(msg(
            "You need a computer to build anything: {{path}} (second-hand is fine).",
            &[("path", msg(path, &[]).into())],
        ));
    }
    let name = o.name.trim().to_owned();
    if name.is_empty() {
        return say("Give the product a name.");
    }
    let same = |p: &Product| p.name.to_lowercase() == name.to_lowercase();
    if s.products.iter().any(same) {
        return say("You already have a product with that name.");
    }
    if o.features.is_empty() {
        return say("Pick at least one MVP feature.");
    }
    let team = s.teams.iter().position(|t| t.id == o.team);
    let id = create(s, o, &name);
    let body = match team {
        None => msg("No team is on it yet: assign one on the Teams screen.", &[]),
        Some(t) => {
            build(&mut s.teams[t], id);
            let who = crate::hiring::team_name(&s.teams[t]);
            msg("{{name}} is building it.", &[("name", who)])
        }
    };
    let named = || ("name", Value::from(name.as_str()));
    let head = msg("{{name}} is in development", &[named()]);
    feed(s, "", head, body, None, None);
    Some(msg("{{name}} is in development.", &[named()]))
}
/// A team with room for one more product takes it.
fn build(t: &mut Team, id: String) {
    let n = t.alloc.iter().filter(|a| a.target.kind == "product");
    if !all_products(t) && n.count() >= 2 * t.members.len().max(1) {
        return;
    }
    let share = if t.alloc.is_empty() { 1.0 } else { 0.3 };
    let target = ActivityTarget {
        kind: "product".into(),
        id: Some(id),
    };
    clients::add(t, target, share);
}
pub fn create(s: &mut GameState, o: NewProduct, name: &str) -> String {
    let cat = category(&o.cat);
    let parts = |g: &str| tables().stack(g, o.stack.part(g));
    let skill = |g: &str| parts(g).filter(|x| x.v != "none").map(|x| x.skill.clone());
    let cost = crate::stack::GROUPS;
    let cost = cost.iter().filter_map(|g| parts(g));
    let cost = cost.fold(0.0, |a, x| a + x.cost);
    let model = tables().models.get(&o.model);
    let (price, conv) = model.map_or((0.0, 0.0), |m| (m.price, m.conv));
    let sells = cat.b2b && o.model != "ads";
    let industry = o.industry.filter(|i| cat.b2b && !i.is_empty());
    let value = industry.as_deref().and_then(|i| tables().industries.get(i));
    let value = value.filter(|_| sells).map_or(1.0, |i| i.value);
    let id = s.uid("p");
    let color = COLORS[s.products.len() % COLORS.len()];
    let mut features: Vec<Feature> = Vec::new();
    let first = o.features.iter().map(|n| (n, "mvp"));
    let later = cat.features.iter().filter(|n| !o.features.contains(n));
    for (i, (n, origin)) in first.chain(later.map(|n| (n, "category"))).enumerate() {
        features.push(Feature {
            id: s.uid("ft"),
            name: n.clone(),
            status: if i == 0 { "wip" } else { "todo" }.into(),
            origin: origin.into(),
            ..Feature::default()
        });
    }
    let mut p = Product {
        id: id.clone(),
        name: name.to_owned(),
        cat: o.cat,
        model: o.model,
        price: Num(price * if sells { 1.5 } else { 1.0 } * value),
        conv: Num(conv),
        color: color.into(),
        tech: ProductStack {
            backend: skill("backend"),
            frontend: skill("frontend"),
            client: skill("client"),
            db: skill("db"),
            host: skill("host"),
        },
        stage: "dev".into(),
        created: s.day,
        ver: [Num(0.0), Num(1.0), Num(0.0)],
        features,
        industry,
        priorities: ProductPriorities {
            features: Num(0.7),
            bugs: Num(0.5),
            debt: Num(0.2),
            ..ProductPriorities::default()
        },
        auto_pick: true,
        stack_quality: Num(o.stack.quality()),
        uptime: Num(1.0),
        host_base: Num((cost * 120.0).max(150.0)),
        last_news: Num(-99.0),
        sponsorships: Some(Vec::new()),
        stack: o.stack,
        ..Product::default()
    };
    (p.gtm.sre, p.gtm.sec) = (Some(Num(0.0)), Some(Num(0.0)));
    (p.fx.p, p.fx.conv, p.fx.churn) = (Num(1.0), Num(1.0), Num(1.0));
    s.products.push(p);
    let at = s.products.len() - 1;
    if s.products[at].industry.is_some() {
        compliance(s, at);
    }
    start_feature(s, at, 0);
    if !s.products[at].ads() {
        let going = going(s, &s.products[at]).all();
        let p = &mut s.products[at];
        p.mkt = Some(Num(going));
        p.price = Num(round(p.usual_price() * 100.0) / 100.0);
    }
    id
}
pub fn launch(s: &mut GameState, id: &str) -> Reply {
    let at = product(s, id)?;
    // in the middle of its launch night, the night ends first
    if s.products[at]
        .night
        .as_ref()
        .is_some_and(|n| n.at != "done")
    {
        return showtime::step(s, id, "skip");
    }
    let day = s.day;
    let p = &mut s.products[at];
    if p.stage != "beta" || p.frozen.is_some() || p.closing.is_some() {
        return None;
    }
    p.stage = "live".into();
    p.launch_day = Some(day);
    p.ver = [Num(1.0), Num(0.0), Num(0.0)];
    p.users = Num(round(*p.users * 1.3));
    let (name, model) = (p.name.clone(), tables().models.get(&p.model));
    let note = model.map_or("", |m| &m.note);
    reputation(s, 2.0, format!("Launched {name} 1.0"));
    let head = msg("{{name}} 1.0 is live", &[("name", name.into())]);
    let body = msg(
        "Paying users from today. {{note}}",
        &[("note", note.into())],
    );
    feed(s, "good", head, body, None, None);
    press_review(s, at);
    None
}
/// Stops the development of a product that stays live, or takes it up again.
fn freeze(s: &mut GameState, id: &str, on: bool) -> Reply {
    let Some(at) = product(s, id) else {
        return say("No such product");
    };
    let p = &s.products[at];
    let since = p.frozen;
    if on == since.is_some() {
        return None;
    }
    let name = ("name", p.name.clone().into());
    if let Some(since) = since {
        let days = *s.day - *since;
        s.products[at].frozen = None;
        let back = teams::thaw(s, at);
        let back = back.unwrap_or_else(|| msg(" Point a team at it in Team → Teams.", &[]));
        let head = msg("{{name}}: development resumed", &[name]);
        let body = msg(
            "Frozen for {{d}} days.{{v1}}",
            &[("d", days.into()), ("v1", back.into())],
        );
        feed(s, "", head, body, None, None);
        return None;
    }
    let what = if p.stage == "dev" {
        "the build pauses where it is"
    } else {
        "it stays live, with ops, support, sales and marketing as before"
    };
    s.products[at].frozen = Some(s.day);
    let moves = teams::release_frozen(s, at);
    let head = msg("{{name}}: development frozen", &[name]);
    let body = msg(
        "No more engineering or design time goes into it; {{v0}}. The team's builders move to their other work.{{rel}}",
        &[("v0", msg(what, &[]).into()), ("rel", moves)],
    );
    feed(s, "", head, body, None, None);
    None
}

fn open_job(s: &mut GameState, mut o: Post) -> Reply {
    let asked = o.team.clone();
    let mut parts = asked.split(':');
    if parts.next() == Some("auto") {
        let on = parts.next().filter(|p| !p.is_empty());
        o.auto = true;
        o.team = team_for(s, &o.role, on, parts.next() == Some("1"));
        teams::works_on(s, &o.team, on);
    }
    let left = o.replaces.take();
    if let Err(why) = post_job(s, o) {
        return Some(why);
    }
    if let Some(key) = left.filter(|k| !k.is_empty()) {
        replaced(s, &key);
    }
    say("Job posted. Applicants arrive over the next days.")
}
/// [M118] Roles this quarter's plan hires, each with the first goal that asks for it.
pub fn planned_roles(s: &GameState) -> BTreeMap<String, String> {
    let role = |key: &str| {
        let mut parts = key.split(':');
        let kind = parts.next().filter(|k| *k == "job" || *k == "jobs")?;
        let role = parts.next()?;
        Some(match role {
            _ if kind == "jobs" => role.to_owned(),
            "mkt" | "marketing" => "marketer".into(),
            "design" => "designer".into(),
            _ => role.to_owned(),
        })
    };
    let mut out = BTreeMap::new();
    let held = s.exec.iter().filter(|e| e.held);
    for o in held.flat_map(|e| e.props.iter().filter(|o| e.picked.contains(&o.id))) {
        for r in o.steps.iter().flatten().filter_map(|x| role(&x.key)) {
            out.entry(r).or_insert_with(|| o.id.clone());
        }
    }
    out
}
/// [M118] Posts from before this quarter's plan that no goal of it asks for.
pub fn stale_jobs(s: &GameState) -> Vec<String> {
    let Some(e) = s.exec.as_ref().filter(|e| e.held) else {
        return Vec::new();
    };
    let wanted = planned_roles(s);
    let advised = |j: &crate::state::JobPost| {
        let src = j.src.as_ref();
        src.is_some_and(|x| x.plain().starts_with("Market advice"))
    };
    let old = s.jobs.iter();
    let old = old.filter(|j| j.posted < e.day && !advised(j) && !wanted.contains_key(&j.role));
    old.map(|j| j.id.clone()).collect()
}
fn close_stale(s: &mut GameState) -> Reply {
    let ids = stale_jobs(s);
    if ids.is_empty() {
        return say("Every open post is still in the plan.");
    }
    s.jobs.retain(|j| !ids.contains(&j.id));
    let mut once = ids;
    once.dedup();
    Some(closed(
        "Closed {{size}} post{{v1}} this quarter's plan doesn't need.",
        "size",
        once.len() as f64,
    ))
}
/// The rules for client work taken without asking you.
fn autopilot(s: &mut GameState, v: SalesRules) -> Reply {
    let usual = round((day_rate(s.year()) * city_price(s.home_city())) / 10.0) * 10.0;
    let mut a = s.auto_clients.take().unwrap_or(GameStateAutoClients {
        on: false,
        min_day: Num(usual),
        max_jobs: Num(2.0),
        neg: None,
    });
    a.on = v.on.unwrap_or(a.on);
    a.min_day = v.min_day.map_or(a.min_day, Num);
    a.max_jobs = v.max_jobs.map_or(a.max_jobs, Num);
    let asked = v.neg.is_some();
    a.neg = v.neg.or(a.neg);
    if let Some(p) = &mut s.client_policy {
        if v.min_day.is_some() {
            p.min_day = Some(a.min_day);
        }
        if v.max_jobs.is_some() {
            p.max_jobs = Some(a.max_jobs);
        }
        if let Some(n) = a.neg.as_ref().filter(|_| asked) {
            let to = p.neg.get_or_insert_default();
            to.price = n.price.or(to.price);
            to.time = n.time.or(to.time);
            to.pay = n.pay.or(to.pay);
        }
    }
    let on = a.on;
    s.auto_clients = Some(a);
    say(if on {
        "Sales autopilot on: your salesperson takes client work that fits the rules."
    } else {
        "Sales autopilot off."
    })
}

/// Changes how someone is taken on, with a new contract.
fn engage(s: &mut GameState, id: &str, eng: &str, provider: Option<&str>) -> Reply {
    let i = s.people.iter().position(|p| p.id == id)?;
    let p = &s.people[i];
    if is_founder(p) {
        return None;
    }
    let remote = p.mode.as_deref() == Some("remote");
    let cc = if remote {
        p.cc.clone()
    } else {
        office_country(s, p).to_owned()
    };
    let (was, y) = (engaged(s, p).to_owned(), s.year());
    let who = || ("v1", Value::from(first_word(&p.name)));
    let country = || ("v0", Value::from(tables().country_name(&cc)));
    if eng == "employee" && !has_entity(s, &cc) {
        return Some(msg(
            "You need an entity in {{v0}} to employ {{v1}} directly.",
            &[country(), who()],
        ));
    }
    let mut through = None;
    if eng == "eor" {
        let all = &tables().providers;
        let asked = all.iter().find(|x| Some(x.id.as_str()) == provider);
        let open = all.iter().filter(|x| covers(x, &cc, y));
        let cheapest = || open.min_by(|a, b| fee(s, a).total_cmp(&fee(s, b)));
        let Some(pv) = asked.or_else(cheapest).filter(|x| covers(x, &cc, y)) else {
            return Some(msg("No provider covers {{v0}}.", &[country()]));
        };
        through = Some(pv);
        let new = GameStateEorAcc {
            since: s.day,
            plan: "monthly".into(),
            ..GameStateEorAcc::default()
        };
        let all = s.eor_acc.get_or_insert_default();
        all.entry(pv.id.clone()).or_insert(new);
    }
    let day = *s.day;
    let p = &mut s.people[i];
    p.eor = through.map(|x| x.id.clone());
    let own = |e: &str| matches!(e, "contractor" | "freelance");
    let staff = |e: &str| matches!(e, "employee" | "eor");
    // an invoice covers its own social security: a payroll contract takes it out again
    if own(&was) && staff(eng) {
        p.salary = Num(round(*p.salary / invoice_rate(&was, &cc, y) / 50.0) * 50.0);
    }
    if staff(&was) && own(eng) {
        p.salary = Num(round((*p.salary * invoice_rate(eng, &cc, y)) / 50.0) * 50.0);
    }
    p.eng = Some(eng.into());
    p.until = (eng == "freelance").then_some(Num(day + 182.0));
    if !own(eng) {
        p.cman = None;
    }
    let kind = match eng {
        "employee" => "employee",
        "contractor" => "contractor",
        "freelance" => "freelancer",
        _ => "through an EOR",
    };
    let by = through.map_or_else(String::new, |x| format!(" ({})", x.name));
    Some(msg(
        "{{v0}}: now {{v1}}{{v2}}, {{v3}} a month.",
        &[
            ("v0", first_word(&p.name).into()),
            ("v1", kind.into()),
            ("v2", by.into()),
            ("v3", euros(*p.salary).into()),
        ],
    ))
}
/// The clauses someone signs: contractors have no non-compete.
fn clauses_for(p: &Person, t: &JobClauses) -> JobClauses {
    let own = matches!(p.eng.as_deref(), Some("contractor" | "freelance"));
    JobClauses {
        nc: if own { Num(0.0) } else { t.nc },
        ..t.clone()
    }
}
pub fn clauses_match(p: &Person, t: &JobClauses) -> bool {
    let (a, b) = (p.clauses.clone().unwrap_or_default(), clauses_for(p, t));
    a.nc == b.nc && a.ip == b.ip && a.conf == b.conf
}
fn update_clauses(s: &mut GameState, id: Option<&str>) -> Reply {
    let t = clauses(s);
    let id = id.filter(|x| !x.is_empty());
    let old = |p: &&mut Person| {
        !is_founder(p)
            && p.notice.is_none_or(|d| *d == 0.0)
            && id.is_none_or(|x| x == p.id)
            && !clauses_match(p, &t)
    };
    let mut names: Vec<String> = Vec::new();
    for p in s.people.iter_mut().filter(old) {
        p.clauses = Some(clauses_for(p, &t));
        names.push(p.name.clone());
    }
    let n = names.len() as f64;
    match (names.into_iter().next(), id) {
        (None, Some(_)) => say("That contract already matches the current clauses."),
        (None, None) => say("Every contract already matches the current clauses."),
        (Some(name), Some(_)) => Some(msg(
            "Updated {{name}}'s contract.",
            &[("name", name.into())],
        )),
        _ => Some(msg("Updated {{n}} contracts.", &[("n", n.into())])),
    }
}

/// A look at the books of a company for sale.
fn due_diligence(s: &mut GameState, id: &str) -> Reply {
    let deals = s.world.as_ref().and_then(|w| w.deals.as_ref());
    let Some(d) = deals.and_then(|all| all.iter().find(|d| d.id == id)) else {
        return say("That deal is gone.");
    };
    if d.dd == Some(true) {
        return None;
    }
    let cost = check_cost(d);
    if *s.cash < cost {
        return Some(msg(
            "Due diligence costs {{v0}}. You have {{v1}}.",
            &[("v0", euros(cost).into()), ("v1", euros(*s.cash).into())],
        ));
    }
    let name = d.name.clone();
    spend(s, "Professional services|Due diligence", cost, name, false);
    let deals = s.world.as_mut().and_then(|w| w.deals.as_mut())?;
    let d = deals.iter_mut().find(|d| d.id == id)?;
    d.dd = Some(true);
    (d.lo, d.hi) = (d.margin, d.margin);
    None
}

/// What an outsourcing company earned in a year, how fast it grows and what it keeps.
pub struct Services {
    pub revenue: f64,
    pub growth: f64,
    pub margin: f64,
    /// a month, over the year
    pub usual_cost: f64,
    /// months the figures cover: fewer than 12 for a young company
    pub months: f64,
}
pub fn services(s: &GameState, x: &Sub) -> Services {
    let mut at = std::collections::HashMap::new();
    for (i, p) in s.people.iter().enumerate() {
        at.entry(p.id.as_str()).or_insert(i);
    }
    let (day, monthly_cost) = (*s.day, monthly_cost(s, x, &at));
    let between = |from: f64, to: f64| {
        let log = x.rev_log.iter().flatten();
        let log = log.filter(|e| *e.d > day - from && *e.d <= day - to);
        log.fold(0.0, |a, e| a + *e.amt)
    };
    let (revenue, before) = (between(365.0, f64::NEG_INFINITY), between(730.0, 365.0));
    let months = ((day - *x.since) / 30.4).clamp(1.0, 12.0);
    let costs = x.cost_log.iter().flatten();
    let costs: Vec<f64> = costs
        .filter(|e| *e.d > day - 365.0)
        .map(|e| *e.amt)
        .collect();
    let usual_cost = if costs.is_empty() {
        monthly_cost
    } else {
        (costs.iter().fold(0.0, |a, v| a + v) + monthly_cost) / (costs.len() + 1) as f64
    };
    Services {
        revenue,
        growth: if before > 0.0 {
            (revenue / before - 1.0).clamp(-0.5, 1.0)
        } else {
            0.0
        },
        margin: if revenue > 0.0 {
            (revenue - usual_cost * months) / revenue
        } else {
            0.0
        },
        usual_cost,
        months,
    }
}
/// What a company you own is worth.
pub fn sub_worth(s: &GameState, x: &Sub) -> f64 {
    let when = s.date().map_or(0.0, |d| {
        let (y, m, _) = d.parts();
        y as f64 + (m - 1) as f64 / 12.0
    });
    if is_outsourcing(x) {
        let v = services(s, x);
        // [#350] it has to hire for every euro it adds
        let growth = v.growth.clamp(-0.2, 0.2);
        worth(when, v.revenue, growth, v.margin)
            * (SERVICES_WORTH / times_sales(when).max(0.01)).min(1.0)
    } else {
        worth(when, *x.rev, *x.g, *x.margin)
    }
}
/// What a buyer pays for it.
pub fn sub_price(s: &GameState, x: &Sub) -> f64 {
    (round((sub_worth(s, x) * 0.9) / 1_000.0) * 1_000.0).max(0.0)
}
fn sale(x: &Sub, price: f64) -> MaEvent {
    let items = x.items.as_ref();
    MaEvent {
        kind: "sold".into(),
        target_id: Some(x.id.clone()),
        target_name: Some(x.name.clone()),
        target_cc: x.cc.clone(),
        target_city: x.city.clone(),
        founded: x.founded,
        what: x.what.clone(),
        price: Some(Num(price)),
        rev: Some(x.rev),
        heads: Some(x.heads),
        products: Some(x.products),
        product_names: items.map(|all| all.iter().map(|t| t.name.clone()).collect()),
        sub_id: Some(x.id.clone()),
        status: Some("sold".into()),
        ..MaEvent::default()
    }
}
fn sell_sub(s: &mut GameState, id: &str) -> Reply {
    let x = s.subs.iter().flatten().find(|x| x.id == id)?.clone();
    let price = sub_price(s, &x);
    if is_outsourcing(&x) {
        if price == 0.0 {
            return say(
                "Nobody would pay for it yet: it needs a record of paid work. You can close it instead.",
            );
        }
        return sell_services(s, &x, price);
    }
    earn(
        s,
        &format!("Asset sales|{}", x.name),
        price,
        "sold a subsidiary",
    );
    insolvency::record_deal(s, sale(&x, price));
    drop_sub(s, id);
    let head = msg("You sold {{name}}", &[("name", x.name.into())]);
    let body = msg(
        "{{v0}} (you paid {{v1}}).",
        &[("v0", euros(price).into()), ("v1", euros(*x.paid).into())],
    );
    feed(s, "", head, body, None, None);
    None
}
fn drop_sub(s: &mut GameState, id: &str) {
    if let Some(all) = &mut s.subs {
        all.retain(|x| x.id != id);
    }
}
/// [#356] Sells an outsourcing company with its people, clients and unfinished work.
fn sell_services(s: &mut GameState, x: &Sub, price: f64) -> Reply {
    let ours = |id: &Option<String>| id.as_ref() == Some(&x.id);
    let teams: Vec<String> = s
        .teams
        .iter()
        .filter(|t| ours(&t.sub))
        .map(|t| t.id.clone())
        .collect();
    let members: Vec<String> = s
        .teams
        .iter()
        .filter(|t| ours(&t.sub))
        .flat_map(|t| t.members.clone())
        .collect();
    let goes = |p: &Person| !is_founder(p) && members.contains(&p.id);
    let people: Vec<usize> = (0..s.people.len())
        .filter(|i| goes(&s.people[*i]))
        .collect();
    let n = people.len() as f64;
    let mut e = sale(x, price);
    e.rev = Some(Num(round(services(s, x).revenue)));
    e.heads = Some(Num(n));
    e.products = Some(Num(0.0));
    e.product_names = None;
    insolvency::record_deal(s, e);
    for i in people {
        let p = &s.people[i];
        let why = Why {
            kind: "sold",
            reasons: None,
            hr: None,
            pay: *p.salary / s.local_market(p, *p.level).max(1.0),
            regret: None,
        };
        record(s, i, why);
        if let Some(e) = s.exits.as_mut().and_then(|all| all.last_mut()) {
            e.to = Some(x.name.clone());
            e.replaced = Some(true);
        }
    }
    let work = s.contracts.iter().filter(|c| ours(&c.sub));
    let work: Vec<String> = work.map(|c| c.id.clone()).collect();
    let (gone, stay) = std::mem::take(&mut s.people).into_iter().partition(&goes);
    s.people = stay;
    let gone: Vec<Person> = gone;
    for p in &gone {
        forget(s, p);
    }
    for o in s.orgs.iter_mut().flatten() {
        o.teams.retain(|t| !teams.contains(t));
    }
    s.teams.retain(|t| !teams.contains(&t.id));
    s.jobs.retain(|j| !teams.contains(&j.team));
    s.contracts.retain(|c| !work.contains(&c.id));
    let theirs = |t: &ActivityTarget| {
        t.kind == "contract" && t.id.as_ref().is_some_and(|id| work.contains(id))
    };
    for t in &mut s.teams {
        t.alloc.retain(|a| !theirs(&a.target));
    }
    for i in s.receivables.iter_mut().filter(|i| ours(&i.sub)) {
        i.sub = None;
    }
    drop_sub(s, &x.id);
    let cat = format!("Asset sales|{}", x.name);
    earn(s, &cat, price, "sold a subsidiary");
    expire_decisions(s);
    let name = || ("name", Value::from(x.name.as_str()));
    let v0 = || ("v0", Value::from(euros(price)));
    let head = msg("You sold {{name}}", &[name()]);
    let body = msg(
        "{{v0}}. Its {{n}} people went with it and keep their contracts. Invoices already sent are still paid to you.",
        &[v0(), ("n", n.into())],
    );
    feed(s, "", head, body, None, None);
    Some(msg("{{name}} sold for {{v0}}.", &[name(), v0()]))
}
