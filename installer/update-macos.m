// Run Cocoa on its own main thread, independent of the background Python service.
#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>

@interface UpdateWindow : NSObject <NSApplicationDelegate, SPUUpdaterDelegate>
@property(strong) SPUUpdater *updater;
@end

@implementation UpdateWindow
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSBundle *host = NSBundle.mainBundle;
    SPUStandardUserDriver *driver = [[SPUStandardUserDriver alloc] initWithHostBundle:host delegate:nil];
    self.updater = [[SPUUpdater alloc] initWithHostBundle:host applicationBundle:host userDriver:driver delegate:self];
    self.updater.userAgentString = @"ForeverLink";
    self.updater.automaticallyChecksForUpdates = NO;
    self.updater.automaticallyDownloadsUpdates = NO;
    self.updater.sendsSystemProfile = NO;
    if (![self.updater startUpdater:NULL]) {
        [NSApp terminate:nil];
        return;
    }
    [NSApp activateIgnoringOtherApps:YES];
    [self.updater checkForUpdates];
    putchar('1');
    fflush(stdout);
}
- (BOOL)updater:(SPUUpdater *)updater mayPerformUpdateCheck:(SPUUpdateCheck)check error:(NSError **)error {
    return check == SPUUpdateCheckUpdates;
}
- (void)updater:(SPUUpdater *)updater didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)check error:(NSError *)error {
    [NSApp terminate:nil];
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        UpdateWindow *delegate = [UpdateWindow new];
        app.delegate = delegate;
        [app run];
        (void)delegate.updater;
    }
    return 0;
}
