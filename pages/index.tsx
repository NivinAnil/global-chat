import Head from 'next/head';
import Chat from '@/components/Chat';

export default function Home() {
    return (
        <>
            <Head>
                <title>BuzzChat</title>
                <meta name="description" content="Anonymous, ephemeral, real-time chat" />
                <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
                <meta name="theme-color" content="#1e1e1e" />
                <meta name="apple-mobile-web-app-capable" content="yes" />
                <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
                <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
                <link rel="apple-touch-icon" href="/favicon.svg" />
                <link rel="manifest" href="/manifest.json" />
            </Head>
            <Chat />
        </>
    );
}
