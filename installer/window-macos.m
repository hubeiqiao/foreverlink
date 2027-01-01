// The app's own window for its own local pages. Every other address opens in the player's browser.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Window : NSObject <NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler>
@property(strong) NSWindow *window;
@property(strong) WKWebView *web;
@property(strong) NSURL *start;
@end

static NSString *const Opened = @"local.foreverlink.home-opened";

@implementation Window
- (BOOL)home { return [self.start.query hasPrefix:@"ticket="]; }
// Only one home page stays open: the newest. A window that is installing or removing is never closed.
- (void)announce {
    [NSDistributedNotificationCenter.defaultCenter postNotificationName:Opened
        object:@(getpid()).stringValue userInfo:nil deliverImmediately:YES];
}
- (void)otherOpened:(NSNotification *)note {
    if ([self home] && ![note.object isEqual:@(getpid()).stringValue]) [NSApp terminate:nil];
}
- (BOOL)local:(NSURL *)url {
    return [url.scheme isEqualToString:@"http"] && [url.host isEqualToString:@"127.0.0.1"];
}
// The home page shows itself larger in a larger window. companion/home_page.py does the same on Windows.
- (NSSize)homeSize {
    NSSize room = (self.window.screen ?: NSScreen.mainScreen).visibleFrame.size;
    CGFloat scale = MAX(1, MIN(MIN(room.width * .85 / 1160, room.height * .9 / 740), 1.6));
    return NSMakeSize(round(1160 * scale), round(740 * scale));
}
- (void)fit:(NSSize)size {
    NSRect screen = (self.window.screen ?: NSScreen.mainScreen).visibleFrame, frame = self.window.frame;
    size = NSMakeSize(MIN(size.width, screen.size.width - 40), MIN(size.height, screen.size.height - 20));
    CGFloat x = NSMidX(frame) - size.width / 2, y = NSMidY(frame) - size.height / 2;
    x = MAX(NSMinX(screen), MIN(x, NSMaxX(screen) - size.width));
    y = MAX(NSMinY(screen), MIN(y, NSMaxY(screen) - size.height));
    [self.window setFrame:NSMakeRect(x, y, size.width, size.height) display:YES animate:NO];
}
- (void)openOutside:(NSURL *)url {
    if ([@[@"https", @"mailto"] containsObject:url.scheme.lowercaseString]) [NSWorkspace.sharedWorkspace openURL:url];
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    WKWebViewConfiguration *settings = [WKWebViewConfiguration new];
    settings.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [settings.userContentController addScriptMessageHandler:self name:@"foreverlink"];
    NSRect screen = NSScreen.mainScreen.visibleFrame;
    NSSize size = [self home] ? [self homeSize] : NSMakeSize(780, 780);
    size = NSMakeSize(MIN(size.width, screen.size.width - 40), MIN(size.height, screen.size.height - 20));
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, size.width, size.height)
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable |
                  NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView
        backing:NSBackingStoreBuffered defer:NO];
    self.window.releasedWhenClosed = NO;
    self.window.title = @"ForeverLink";
    self.window.titleVisibility = NSWindowTitleHidden;
    self.window.titlebarAppearsTransparent = YES;
    self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    self.window.backgroundColor = [NSColor colorWithSRGBRed:.05 green:.035 blue:.02 alpha:1];
    self.window.minSize = NSMakeSize(420, 380);
    self.window.delegate = self;
    self.web = [[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:settings];
    self.web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    [self.web setValue:@NO forKey:@"drawsBackground"];
    [self.window.contentView addSubview:self.web];
    [self.web loadRequest:[NSURLRequest requestWithURL:self.start]];
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [NSDistributedNotificationCenter.defaultCenter addObserver:self selector:@selector(otherOpened:) name:Opened
        object:nil suspensionBehavior:NSNotificationSuspensionBehaviorDeliverImmediately];
    if ([self home]) [self announce];
    // Close a home page whose app was removed. WebKit slows the timers of a page that nobody can see.
    __block int missing = 0;
    NSString *info = [NSBundle.mainBundle.bundlePath stringByAppendingPathComponent:@"Contents/Info.plist"];
    [NSTimer scheduledTimerWithTimeInterval:3 repeats:YES block:^(NSTimer *timer) {
        // An update swaps the app, so one missing moment proves nothing.
        missing = [NSFileManager.defaultManager fileExistsAtPath:info] ? 0 : missing + 1;
        if (missing > 1 && [self home]) [NSApp terminate:nil];
    }];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if ([self local:url]) {
        // A window opened for setup grows when it moves on to the home page.
        if (action.targetFrame.isMainFrame && ![url.port isEqual:self.start.port]) {
            self.start = url;
            [self fit:[self homeSize]];
            [self announce];
        }
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    if ([url.scheme isEqualToString:@"about"]) { decide(WKNavigationActionPolicyAllow); return; }
    decide(WKNavigationActionPolicyCancel);
    [self openOutside:url];
}
- (WKWebView *)webView:(WKWebView *)web createWebViewWithConfiguration:(WKWebViewConfiguration *)settings
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    if ([self local:action.request.URL]) [web loadRequest:action.request];
    else [self openOutside:action.request.URL];
    return nil;
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![self local:message.frameInfo.request.URL] || ![message.body isKindOfClass:NSDictionary.class]) return;
    if (message.body[@"close"]) { [NSApp terminate:nil]; return; }
    if (message.body[@"reopen"]) {
        NSWorkspaceOpenConfiguration *again = [NSWorkspaceOpenConfiguration configuration];
        again.createsNewApplicationInstance = YES;
        [NSWorkspace.sharedWorkspace openApplicationAtURL:NSBundle.mainBundle.bundleURL configuration:again
            completionHandler:^(NSRunningApplication *app, NSError *error) {
                if (!error) dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
            }];
        return;
    }
    NSNumber *height = message.body[@"height"];
    if ([height isKindOfClass:NSNumber.class]) {
        [self fit:NSMakeSize(self.window.frame.size.width, MAX(380, MIN(1200, height.doubleValue)))];
        return;
    }
    NSString *label = message.body[@"folder"];
    if (![label isKindOfClass:NSString.class]) return;
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = NO;
    panel.canChooseDirectories = YES;
    panel.message = label;
    panel.directoryURL = [NSURL fileURLWithPath:@"/Applications"];
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) {
        if (answer != NSModalResponseOK || !panel.URL) return;
        [self.web callAsyncJavaScript:@"window.folder(path)" arguments:@{@"path": panel.URL.path}
            inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
    }];
}
@end

static NSMenu *Menu(void) {
    // Without these, Command-C, Command-W and Command-Q do nothing.
    NSMenu *bar = [NSMenu new];
    NSArray *groups = @[@[@[@"Quit ForeverLink", @"terminate:", @"q"]],
                        @[@[@"Cut", @"cut:", @"x"], @[@"Copy", @"copy:", @"c"], @[@"Paste", @"paste:", @"v"], @[@"Select All", @"selectAll:", @"a"]],
                        @[@[@"Close", @"performClose:", @"w"], @[@"Minimize", @"performMiniaturize:", @"m"]]];
    NSArray *names = @[@"ForeverLink", @"Edit", @"Window"];
    for (NSUInteger i = 0; i < groups.count; i++) {
        NSMenuItem *top = [bar addItemWithTitle:names[i] action:nil keyEquivalent:@""];
        NSMenu *menu = [[NSMenu alloc] initWithTitle:names[i]];
        for (NSArray *row in groups[i]) [menu addItemWithTitle:row[0] action:NSSelectorFromString(row[1]) keyEquivalent:row[2]];
        top.submenu = menu;
    }
    return bar;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        Window *delegate = [Window new];
        delegate.start = argc == 2 ? [NSURL URLWithString:@(argv[1])] : nil;
        if (!delegate.start || ![delegate local:delegate.start]) return 2;
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        app.mainMenu = Menu();
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
